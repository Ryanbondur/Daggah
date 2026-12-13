import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'esbuild';
import type { Plugin, ResolvedConfig } from 'vite';

/**
 * Emit dist/sw.js after the client build. The worker precaches the hashed
 * JS and CSS chunks only. Images and fonts use stale-while-revalidate as
 * the page requests them, so a first visit does not download them twice
 * and does not pull every unicode-range font.
 */
export function daggahSwPlugin(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'daggah-sw',
    apply: 'build',
    configResolved(resolved) {
      config = resolved;
    },
    async closeBundle() {
      const outDir = config.build.outDir;
      const indexHtml = await readFile(join(outDir, 'index.html'), 'utf8');
      const assetsDir = join(outDir, 'assets');
      const entries = await readdir(assetsDir, { withFileTypes: true });
      const prefix = config.base.endsWith('/') ? config.base : `${config.base}/`;
      const precache = new Set<string>();

      for (const entry of entries) {
        if (!entry.isFile()) continue;
        if (!entry.name.endsWith('.js') && !entry.name.endsWith('.css')) continue;
        precache.add(`${prefix}assets/${entry.name}`);
      }

      const files = [...precache].sort();
      const version = createHash('sha256').update(`${files.join('\n')}\n${indexHtml}`).digest('hex').slice(0, 12);
      const result = await build({
        absWorkingDir: config.root,
        entryPoints: ['src/sw/sw.ts'],
        bundle: true,
        format: 'iife',
        platform: 'browser',
        target: ['es2022'],
        write: false,
        logLevel: 'silent',
        define: {
          __DAGGAH_SW_VERSION__: JSON.stringify(version),
          __DAGGAH_SW_PRECACHE__: JSON.stringify(files),
          __DAGGAH_SW_INDEX__: JSON.stringify(indexHtml),
        },
      });
      const text = result.outputFiles?.[0]?.text;
      if (!text) throw new Error('service worker bundle was empty');
      await writeFile(join(outDir, 'sw.js'), `/* daggah-sw ${version} */\n${text}`);
      console.log(`service worker ${version} precache ${files.length} files`);
    },
  };
}
