import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(import.meta.dirname, '../style.css'), 'utf8');

function landscapeBlock(): string {
  const start = css.indexOf('@media (orientation: landscape) and (max-height: 520px)');
  const end = css.indexOf('/* Narrow parchment column', start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return css.slice(start, end);
}

describe('landscape phone scale', () => {
  const block = landscapeBlock();

  it('defines height-based type, spacing, and a 40px touch floor', () => {
    expect(block).toMatch(/--ls-type-md:\s*clamp\(12px,\s*3svh,\s*15px\)/);
    expect(block).toMatch(/--ls-type-sm:\s*clamp\(10px,\s*2\.6svh,\s*13px\)/);
    expect(block).toMatch(/--ls-space-md:\s*clamp\(6px,\s*1\.6svh,\s*10px\)/);
    expect(block).toMatch(/--ls-touch:\s*40px/);
  });

  it('keeps compare stat rows on one line and scrolls cards inside the frame', () => {
    expect(block).toMatch(/#frame\.landscape-phone\s+\.cmp\s*\{[^}]*max-height:\s*100%/s);
    expect(block).toMatch(/#frame\.landscape-phone\s+\.cmp\s*\{[^}]*overflow:\s*auto/s);
    expect(block).toMatch(/#frame\.landscape-phone\s+\.card\s*\{[^}]*background-color:\s*var\(--parch-fill\)/s);
    expect(block).toMatch(/#frame\.landscape-phone\s+\.card\s*\{[^}]*background-image:\s*var\(--tex-parch\)/s);
    expect(block).not.toMatch(/\/art\/ui\/parchment\.jpg/);
    expect(block).toMatch(/#frame\.landscape-phone\s+\.card\s+\.st\s*\{[^}]*white-space:\s*nowrap/s);
    expect(block).toMatch(
      /#frame\.landscape-phone\s+\.card\s+\.st\s*\{[^}]*font-size:\s*var\(--ls-type-sm\)/s,
    );
    expect(block).toMatch(/#frame\.landscape-phone\s+\.cmp-wrap\s*\{[^}]*max-height:\s*100%/s);
    expect(block).toMatch(/#frame\.landscape-phone\s+\.cmp-btns\s*>\s*\.btn[^}]*min-height:\s*var\(--ls-touch\)/s);
  });

  it('lets result sheets scroll without clipping KO chips under the action button', () => {
    expect(block).toMatch(/#frame\.landscape-phone\s+\.sheet\s*\{[^}]*min-height:\s*0/s);
    expect(block).toMatch(/#frame\.landscape-phone\s+\.sheet\s*\{[^}]*overflow:\s*hidden/s);
    expect(block).toMatch(/#frame\.landscape-phone\s+\.sheet\s+\.body\s*\{[^}]*overflow-y:\s*auto/s);
    expect(block).toMatch(/#frame\.landscape-phone\s+\.sheet\s+\.btns\s*\{[^}]*flex-shrink:\s*0/s);
    expect(block).toMatch(/#frame\.landscape-phone\s+\.replay-strip\s*\{[^}]*minmax\(0,\s*1fr\)/s);
    expect(block).toMatch(/#frame\.landscape-phone\s+\.replay-chip\s*\{[^}]*min-width:\s*0/s);
    expect(block).toMatch(/#frame\.landscape-phone\s+\.sheet\s+\.row[\s\S]*?font-size:\s*var\(--ls-type-sm\)/);
  });

  it('fits the dungeon chest reel and keeps Skip at the 40px touch floor', () => {
    expect(block).toMatch(/#frame\.landscape-phone\s+\.dungeon-chest-window/);
    expect(block).toMatch(
      /#frame\.landscape-phone\s+\.dungeon-chest-skip[\s\S]*?min-height:\s*var\(--ls-touch\)/,
    );
    expect(block).toMatch(/#frame\.landscape-phone\s+\.dungeon-chest-slot/);
  });

  it('keeps toasts compact on the stage column', () => {
    expect(block).toMatch(/#frame\.landscape-phone\s+#toasts\s*\{[^}]*width:\s*min\(42%,\s*240px\)/s);
    expect(block).toMatch(/#frame\.landscape-phone\s+\.toast\s*\{[^}]*font-size:\s*var\(--ls-type-sm\)/s);
    expect(block).toMatch(/#frame\.landscape-phone\s+\.toast\s*\{[^}]*padding:\s*4px\s+10px/s);
  });

  it('fits tab labels and keeps a 40px tap target', () => {
    expect(block).toMatch(/#frame\.landscape-phone\s+\.clan-sec,[\s\S]*?min-height:\s*var\(--ls-touch\)/);
    expect(block).toMatch(/#frame\.landscape-phone\s+\.clan-sec\s*\{[^}]*font-size:\s*clamp\(10px,\s*3\.5cqi/s);
    expect(block).toMatch(/#frame\.landscape-phone\s+\.tabs\s+\.tb\s*\{[^}]*min-height:\s*var\(--ls-touch\)/s);
    expect(block).toMatch(/@container\s+pane\s*\(max-width:\s*320px\)/);
    expect(block).toMatch(/grid-template-columns:\s*1fr\s+1fr/);
    expect(block).toMatch(/#frame\.landscape-phone\s+\.nav-btn\s*\{[^}]*min-height:\s*var\(--ls-touch\)/s);
    expect(block).toMatch(/#frame\.landscape-phone\s+\.btn\s*\{[^}]*min-height:\s*var\(--ls-touch\)/s);
  });

  it('keeps the in-fight skill bar at the landscape touch floor', () => {
    expect(block).toMatch(/#frame\.landscape-phone\s+\.cast-skillbar/);
    expect(block).toMatch(
      /#frame\.landscape-phone\s+\.cast-skill\s*\{[^}]*min-height:\s*var\(--ls-touch\)/s,
    );
  });
});
