import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(import.meta.dirname, '../style.css'), 'utf8');

describe('sheet / modal overlay opacity (DG-220)', () => {
  it('defines an opaque parchment fill token', () => {
    expect(css).toMatch(/--parch-fill:\s*#ead9b8/);
  });

  it('paints .sheet with opaque fill under the texture (not background shorthand alone)', () => {
    const start = css.indexOf('\n.sheet {');
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf('\n.sheet h2', start));
    expect(block).toMatch(/background-color:\s*var\(--parch-fill\)/);
    expect(block).toMatch(/background-image:\s*var\(--tex-parch\)/);
    expect(block).toMatch(/filter:\s*none/);
    expect(block).not.toMatch(/^\s*background:\s*var\(--tex-parch\)/m);
    expect(css).toMatch(/\.dim\s*\{[^}]*background:\s*rgba\(3,\s*3,\s*8,\s*0\.98\)/s);
  });

  it('paints .card with opaque fill under the texture', () => {
    const start = css.indexOf('\n.card {');
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf('\n.card .hd', start));
    expect(block).toMatch(/background-color:\s*var\(--parch-fill\)/);
    expect(block).toMatch(/background-image:/);
    expect(block).toMatch(/var\(--tex-parch\)/);
  });

  it('keeps landscape sheets/cards on the same parchment token (no broken /art path)', () => {
    expect(css).not.toMatch(/url\(['"]?\/art\/ui\/parchment\.jpg['"]?\)/);
    expect(css).toMatch(
      /#frame\.landscape-phone\s+\.sheet\s*\{[^}]*background-color:\s*var\(--parch-fill\)/s,
    );
    expect(css).toMatch(
      /#frame\.landscape-phone\s+\.sheet\s*\{[^}]*background-image:\s*var\(--tex-parch\)/s,
    );
  });

  it('completes the dim fade keyframes and hides pane/nav while a modal is open', () => {
    const fadeStart = css.indexOf('@keyframes fade');
    expect(fadeStart).toBeGreaterThan(-1);
    const fadeBlock = css.slice(fadeStart, fadeStart + 120);
    expect(fadeBlock).toMatch(/from\s*\{\s*opacity:\s*0/);
    expect(fadeBlock).toMatch(/to\s*\{\s*opacity:\s*1/);
    expect(css).toMatch(/#frame:has\(#modal-root \.dim\)\s+#stage/);
    expect(css).toMatch(/#frame:has\(#modal-root \.dim\)\s+#pane/);
    expect(css).toMatch(/#frame:has\(#modal-root \.dim\)\s+#nav/);
    expect(css).toMatch(/#frame:has\(#modal-root \.dim\)\s+\.quest-fab/);
    expect(css).toMatch(/#frame:has\(#modal-root \.dim\)\s+\.camp-chest-fab/);
    expect(css).toMatch(/#frame:has\(#modal-root \.dim\)\s+#hud/);
    expect(css).toMatch(/#frame:has\(#modal-root \.dim\)\s+\.crystal-wallet/);
    expect(css).toMatch(
      /#frame:has\(#modal-root \.dim\)\s+#stage,[\s\S]*?\.hud-dps\s*\{[^}]*visibility:\s*hidden/s,
    );
  });
});
