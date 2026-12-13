import { defineConfig, type Plugin } from 'vitest/config';
import { daggahApiPlugin } from './vite-plugin-api';
import { daggahSwPlugin } from './vite-plugin-sw';

/**
 * Login title and buttons. Preloading Inter and the HUD faces too kept the
 * render-blocking CSS behind ~130KB of woff2 and added about 600ms to first
 * contentful paint on Slow 4G. Those faces use the metric fallbacks.
 */
const FONT_PRELOAD = ['playfair-display-latin-900-normal', 'playfair-display-latin-800-normal'];

function fontPreloadPlugin(): Plugin {
  let base = '/';
  return {
    name: 'daggah-font-preload',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle) return html;
        const prefix = base.endsWith('/') ? base : `${base}/`;
        const links: { order: number; tag: string }[] = [];
        for (const item of Object.values(ctx.bundle)) {
          if (item.type !== 'asset' || !item.fileName.endsWith('.woff2')) continue;
          const file = item.fileName.split('/').pop() ?? '';
          const order = FONT_PRELOAD.findIndex((name) => file.startsWith(name));
          if (order < 0) continue;
          links.push({
            order,
            tag: `<link rel="preload" href="${prefix}${item.fileName}" as="font" type="font/woff2" crossorigin fetchpriority="high" />`,
          });
        }
        if (!links.length) return html;
        links.sort((a, b) => a.order - b.order);
        return html.replace(/\s*<\/head>/, `\n    ${links.map((link) => link.tag).join('\n    ')}\n  </head>`);
      },
    },
  };
}

// Default `/` for root hosts (e.g. https://daggah.apps.grok.bot).
// GitHub Pages overrides via `vite build --base /Daggah/` in deploy-pages.yml.
export default defineConfig({
  base: '/',
  plugins: [daggahApiPlugin(), fontPreloadPlugin(), daggahSwPlugin()],
  build: {
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/phaser')) return 'phaser';
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
