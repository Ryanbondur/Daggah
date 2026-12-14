import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../game/rng';
import { type Gear, rollItem } from '../data/gear';
import { cardHtml } from './items';
import { cmpBtnLabel, salvageRewardLabel } from './modals';

const css = readFileSync(resolve(import.meta.dirname, '../style.css'), 'utf8');

function ruleBlock(selector: string): string {
  const start = css.indexOf(`\n${selector} {`);
  expect(start, selector).toBeGreaterThan(-1);
  const from = start + 1;
  const end = css.indexOf('\n}', from);
  expect(end).toBeGreaterThan(from);
  return css.slice(from, end + 2);
}

describe('compare card icon + salvage layout', () => {
  it('reserves a fixed icon bay so long names cannot clip the art', () => {
    const hd = ruleBlock('.card .hd');
    expect(hd).toMatch(/position:\s*relative/);
    expect(hd).toMatch(/padding-right:\s*16\.5cqw/);
    expect(hd).toMatch(/min-width:\s*0/);
    const text = ruleBlock('.card .hd-text');
    expect(text).toMatch(/min-width:\s*0/);
    const nm = ruleBlock('.card .nm');
    expect(nm).toMatch(/overflow-wrap:\s*break-word/);
    const ic = ruleBlock('.card .ic');
    expect(ic).toMatch(/position:\s*absolute/);
    expect(ic).toMatch(/right:\s*1\.2cqw/);
    expect(ic).toMatch(/overflow:\s*hidden/);
    const img = ruleBlock('.card .ic img');
    expect(img).toMatch(/object-fit:\s*contain/);
    expect(img).toMatch(/object-position:\s*center/);
  });

  it('keeps Salvage/Replace columns equal and yield chips compact (no stack-overlap)', () => {
    expect(css).toMatch(
      /\.cmp-btns\s*>\s*\.btn\.tan,\s*\.cmp-btns\s*>\s*\.btn\.gold,\s*\.cmp-btns\s*>\s*\.btn\.stone\s*\{[^}]*flex:\s*1 1 0/s,
    );
    const bs = ruleBlock('.cmp-btns > .btn .bs');
    expect(bs).toMatch(/display:\s*flex/);
    expect(bs).toMatch(/flex-wrap:\s*wrap/);
    expect(bs).toMatch(/gap:/);
    const chip = ruleBlock('.cmp-btns > .btn .bs .chip');
    expect(chip).toMatch(/white-space:\s*nowrap/);
    expect(chip).toMatch(/padding:\s*0\.2cqw/);
    expect(chip).toMatch(/color:\s*inherit/);
  });

  it('emits hd-text + ic for long Shoulderwraps names and a chip yield line', () => {
    const item = rollItem(mulberry32(11), {
      gearLevel: 8,
      rarity: 'epic',
      slot: 'shoulders',
      heroClass: 'Mage',
      setId: 'gravemarch',
    });
    // Force the bug-report wording even if the set rolls Epaulets.
    item.name = 'Gravemarch Shoulderwraps';
    const html = cardHtml(item, {
      gear: {} as Gear,
      cp: 12,
      footer: `<div class="cmp-btns"><button type="button" class="btn tan" data-action="cmp-salvage">${cmpBtnLabel('Salvage', salvageRewardLabel(item))}</button></div>`,
    });
    expect(html).toContain('class="hd-text"');
    expect(html).toContain('class="ic"');
    expect(html).toContain('Gravemarch Shoulderwraps');
    expect(html).toMatch(/armor\/cloth\/[^"]+\/shoulders\.webp/);
    expect(html).toMatch(/<span class="chip">\+\d+ dust/);
    expect(html.match(/class="chip"/g)?.length).toBe(1);
  });
});
