import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(import.meta.dirname, '../style.css'), 'utf8');

describe('portrait / landscape pane UI scale', () => {
  it('rebases parchment cqw to #pane (not full #frame width)', () => {
    expect(css).toMatch(/#pane\s*\{[^}]*container-type:\s*inline-size/s);
    expect(css).toMatch(/#pane\s*\{[^}]*container-name:\s*pane/s);
  });

  it('keeps skillbar slots from overflowing their grid track', () => {
    expect(css).toMatch(/\.skillbar\s*\{[^}]*minmax\(0,\s*1fr\)/s);
    expect(css).toMatch(/\.sb-slot\s*\{[^}]*min-width:\s*0/s);
    expect(css).toMatch(/\.sb-slot\s*\{[^}]*max-width:\s*100%/s);
  });

  it('lets playstyle tabs wrap or scale instead of truncating', () => {
    expect(css).toMatch(/\.tabs\s*\.tb\s*\{[^}]*overflow-wrap:\s*anywhere/s);
    expect(css).toMatch(/\.tabs\s*\.tb\s*\{[^}]*font-size:\s*clamp\([^)]*cqi/s);
    expect(css).toMatch(/\.tabs\s*\.tb\s*\{[^}]*min-width:\s*0/s);
  });

  it('caps energy chips to the slot width', () => {
    expect(css).toMatch(/\.sb-slot\s*\.ec\s*\{[^}]*max-width:\s*100%/s);
    expect(css).toMatch(/\.sb-slot\s*\.ec\s*\{[^}]*text-overflow:\s*ellipsis/s);
    expect(css).toMatch(/\.note\s*\{[^}]*overflow-wrap:\s*anywhere/s);
  });

  it('keeps clan leaderboard ranks in a touch-scrollable list (top 100)', () => {
    expect(css).toMatch(/\.lb-rows\s*\{[^}]*overflow-y:\s*auto/s);
    expect(css).toMatch(/\.lb-rows\s*\{[^}]*-webkit-overflow-scrolling:\s*touch/s);
    expect(css).toMatch(/\.lb-list\s*\{[^}]*max-height:\s*min\(58cqh/s);
    expect(css).toMatch(
      /#frame\.landscape-phone\s*\.lb-list\s*\{[^}]*max-height:\s*min\(48cqh/s,
    );
    expect(css).toMatch(/\.lb-meta\s*\{[^}]*white-space:\s*nowrap/s);
    expect(css).toMatch(
      /\.lb-head,\s*\.lb-row\s*\{[^}]*grid-template-columns:\s*7cqw\s+minmax\(0,\s*1fr\)\s+11cqw\s+8cqw\s+11cqw/s,
    );
    expect(css).toMatch(/\.lb-meta\s*\{[^}]*text-align:\s*right/s);
    expect(css).toMatch(
      /\.lb-head,\s*\.lb-row\s*\{[^}]*align-items:\s*center/s,
    );
    expect(css).toMatch(/\.lb-row\s*\{[^}]*height:\s*max\(44px,\s*9\.2cqw\)/s);
    expect(css).toMatch(/\.lb-name\s*\{[^}]*text-overflow:\s*ellipsis/s);
  });

  it('uses fixed px Skills type in landscape-phone (no frame-cqw inflation)', () => {
    expect(css).toMatch(
      /#frame\.landscape-phone\s*\.tabs\s*\.tb\s*\{[^}]*font-size:\s*11px/s,
    );
    expect(css).toMatch(
      /#frame\.landscape-phone\s*\.sb-slot\s*\.ec\s*\{[^}]*font-size:\s*8px/s,
    );
    expect(css).toMatch(/@container\s+pane\s*\(max-width:\s*360px\)/);
  });

  it('hides wide-pane HUD chrome so orb rims cannot poke above the parchment', () => {
    expect(css).toMatch(
      /#frame:has\(#pane\.wide\)\s+\.orb,[\s\S]*?\.speed-btn\s*\{[^}]*visibility:\s*hidden/s,
    );
    expect(css).toMatch(
      /#frame\.landscape-phone:has\(#pane\.wide\)\s+\.orb,[\s\S]*?\.speed-btn\s*\{[^}]*visibility:\s*visible/s,
    );
  });

  it('keeps cinema nav tabs under the stage, not the parchment', () => {
    expect(css).toMatch(
      /#frame\.landscape-phone\s*#nav\s*\{[^}]*padding-right:\s*calc\(100%\s*-\s*var\(--ls-stage-pct\)\)/s,
    );
  });
});
