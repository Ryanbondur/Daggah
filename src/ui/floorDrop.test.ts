import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(resolve(import.meta.dirname, '../style.css'), 'utf8');
const ui = readFileSync(resolve(import.meta.dirname, './index.ts'), 'utf8');

describe('dungeon floor drop visual', () => {
  it('mounts a clickable overlay on the stage', () => {
    expect(ui).toMatch(/id="floor-drop"/);
    expect(ui).toMatch(/data-action="pickup-floor-drop"/);
    expect(ui).toMatch(/pickupFloorDrop\(\)/);
    expect(css).toMatch(/\.floor-drop\s*\{[^}]*pointer-events:\s*auto/s);
    expect(css).toMatch(/\.floor-drop\s*\{[^}]*bottom:\s*6\.7%/s);
    expect(css).toMatch(/\.floor-drop::before\s*\{[^}]*inset:\s*-50%/s);
  });

  it('sits the landscape drop on the visible lane above the overlaid HUD strip', () => {
    expect(css).toMatch(/#frame\.landscape-phone\s+\.floor-drop\s*\{[^}]*bottom:\s*max\(18%,\s*62px\)/s);
  });
});
