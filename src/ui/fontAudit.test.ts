import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');
const LATIN =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';

/** Faces the UI and Phaser text actually request. Italic stays synthetic. */
const LATIN_FILES = [
  'playfair-display-latin-700-normal.woff2',
  'playfair-display-latin-800-normal.woff2',
  'playfair-display-latin-900-normal.woff2',
  'inter-latin-500-normal.woff2',
  'inter-latin-600-normal.woff2',
  'inter-latin-700-normal.woff2',
  'inter-latin-800-normal.woff2',
  'lilita-one-latin-400-normal.woff2',
];

function inRange(cp: number, spec: string): boolean {
  for (const part of spec.split(',')) {
    const piece = part.trim().replace(/^U\+/, '');
    const [start, end] = piece.split('-');
    const lo = Number.parseInt(start!, 16);
    const hi = end ? Number.parseInt(end, 16) : lo;
    if (cp >= lo && cp <= hi) return true;
  }
  return false;
}

describe('latin font faces', () => {
  const css = readFileSync(resolve(ROOT, 'src/fonts.css'), 'utf8');
  const main = readFileSync(resolve(ROOT, 'src/main.ts'), 'utf8');
  const vite = readFileSync(resolve(ROOT, 'vite.config.ts'), 'utf8');

  it('imports only the eight latin woff2 files the UI uses', () => {
    const urls = [...css.matchAll(/url\(([^)]+)\)/g)].map((match) => match[1]!.replace(/['"]/g, ''));
    expect(urls).toHaveLength(LATIN_FILES.length);
    for (const file of LATIN_FILES) {
      expect(urls.some((url) => url.endsWith(file))).toBe(true);
      expect(existsSync(resolve(ROOT, 'node_modules/@fontsource', file.includes('inter') ? 'inter' : file.startsWith('lilita') ? 'lilita-one' : 'playfair-display', 'files', file))).toBe(true);
    }
    expect(css).not.toMatch(/latin-ext|cyrillic|greek|vietnamese|italic/i);
    expect(css).not.toMatch(/\.woff['")]/);
  });

  it('keeps unicode-range and font-display swap on every webfont', () => {
    const faces = css.split('@font-face').slice(1);
    const web = faces.filter((face) => face.includes('.woff2'));
    expect(web).toHaveLength(8);
    for (const face of web) {
      expect(face).toContain('font-display: swap');
      expect(face).toContain(`unicode-range: ${LATIN}`);
    }
    const fallbacks = faces.filter((face) => face.includes('local('));
    expect(fallbacks.length).toBeGreaterThan(8);
    for (const face of fallbacks) {
      expect(face).toContain('size-adjust:');
      expect(face).toContain('ascent-override:');
      expect(face).toContain('descent-override:');
      expect(face).toContain('line-gap-override:');
      expect(face).toContain(`unicode-range: ${LATIN}`);
    }
  });

  it('does not gate the login sheet on document.fonts.load', () => {
    const mount = main.indexOf('mountUI(');
    expect(mount).toBeGreaterThan(0);
    expect(main.slice(0, mount)).not.toMatch(/await[\s\S]*document\.fonts\.load/);
    expect(main.indexOf('await fontsReady')).toBeGreaterThan(main.indexOf('const ensureStage'));
  });

  it('preloads the login serif faces and leaves the HUD faces to the stylesheet', () => {
    expect(vite).toContain('playfair-display-latin-900-normal');
    expect(vite).toContain('playfair-display-latin-800-normal');
    expect(vite).not.toContain('inter-latin-500-normal');
    expect(vite).not.toContain('lilita-one-latin-400-normal');
    expect(vite).toContain("as=\"font\"");
    expect(vite).toContain('crossorigin');
  });

  it('covers accents and punctuation, and lets symbols fall through', () => {
    for (const ch of 'éñüç—–“”‘’•…↑−×·') {
      expect(inRange(ch.codePointAt(0)!, LATIN), ch).toBe(true);
    }
    for (const ch of '→✦≤≥≈') {
      expect(inRange(ch.codePointAt(0)!, LATIN), ch).toBe(false);
    }
  });
});
