import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(import.meta.dirname, '../style.css'), 'utf8');

describe('portrait / landscape pane UI scale', () => {
  it('rebases parchment cqw to #pane (not full #frame width)', () => {
    expect(css).toMatch(/#pane\s*\{[^}]*container-type:\s*inline-size/s);
  });

  it('keeps skillbar slots from overflowing their grid track', () => {
    expect(css).toMatch(/\.skillbar\s*\{[^}]*minmax\(0,\s*1fr\)/s);
    expect(css).toMatch(/\.sb-slot\s*\{[^}]*min-width:\s*0/s);
    expect(css).toMatch(/\.sb-slot\s*\{[^}]*max-width:\s*100%/s);
  });

  it('lets playstyle tabs wrap or scale instead of truncating', () => {
    expect(css).toMatch(/\.tabs\s*\.tb\s*\{[^}]*overflow-wrap:\s*anywhere/s);
    expect(css).toMatch(/\.tabs\s*\.tb\s*\{[^}]*font-size:\s*clamp\(/s);
    expect(css).toMatch(/\.tabs\s*\.tb\s*\{[^}]*min-width:\s*0/s);
  });

  it('caps energy-chip and note density in the narrow parchment', () => {
    expect(css).toMatch(/\.sb-slot\s*\.ec\s*\{[^}]*text-overflow:\s*ellipsis/s);
    expect(css).toMatch(/\.note\s*\{[^}]*overflow-wrap:\s*anywhere/s);
    expect(css).toMatch(/#frame\.landscape-phone\s*\.tabs\s*\.tb\s*\{/s);
    expect(css).toMatch(/#frame\.landscape-phone\s*\.skillbar\s*\{/s);
  });
});
