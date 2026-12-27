/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import {
  applyFightTrack,
  assignIfChanged,
  commitPaneHtml,
  type FightTrack,
} from './index';

function stage(nodes: FightTrack['nodes'], portalHtml: string | null = null): FightTrack {
  return { mode: 'stage', portalHtml, nodes, score: '', dpsHtml: null, dpsText: null };
}

describe('assignIfChanged', () => {
  it('applies a HUD style once when the value does not change', () => {
    const cache = new Map<string, string>();
    const el = document.createElement('div');
    let writes = 0;
    const write = (value: string) => {
      assignIfChanged(cache, 'hp', value, () => {
        writes += 1;
        el.style.height = value;
      });
    };
    write('100%');
    write('100%');
    write('40%');
    expect(writes).toBe(2);
    expect(el.style.height).toBe('40%');
  });
});

describe('applyFightTrack', () => {
  const icon = '<svg class="glyph"></svg>';

  it('updates node classes and boss percent without replacing the icons', () => {
    const track = document.createElement('div');
    applyFightTrack(
      track,
      stage([
        { className: 'node', iconHtml: icon, pct: null },
        { className: 'node boss', iconHtml: icon, pct: '20%' },
      ]),
    );
    const icons = [...track.querySelectorAll('.glyph')];
    const boss = track.querySelector('.boss') as HTMLElement;
    applyFightTrack(
      track,
      stage([
        { className: 'node done', iconHtml: icon, pct: null },
        { className: 'node boss cur', iconHtml: icon, pct: '40%' },
      ]),
    );
    expect([...track.querySelectorAll('.glyph')]).toEqual(icons);
    expect(track.querySelector('.node')?.className).toBe('node done');
    expect(boss.className).toBe('node boss cur');
    expect(boss.querySelector('.pct')?.textContent).toBe('40%');
    expect(track.querySelectorAll('.node')).toHaveLength(2);
  });

  it('rebuilds when the portal appears, then patches the 4v4 score in place', () => {
    const track = document.createElement('div');
    applyFightTrack(track, stage([{ className: 'node', iconHtml: icon, pct: null }]));
    applyFightTrack(
      track,
      stage([{ className: 'node cur', iconHtml: icon, pct: null }], '<span class="portal">P</span>'),
    );
    expect(track.querySelector('.portal')?.textContent).toBe('P');

    const pvp: FightTrack = {
      mode: 'pvp',
      portalHtml: '<span class="portal">S</span>',
      nodes: [],
      score: '0–0',
      dpsHtml: '<span class="pvp-dps-live" title="Top ally DPS">MVP Ada · 10</span>',
      dpsText: 'MVP Ada · 10',
    };
    applyFightTrack(track, pvp);
    const score = track.querySelector('.pvp-score');
    const dps = track.querySelector('.pvp-dps-live');
    applyFightTrack(track, { ...pvp, score: '2–1', dpsText: 'MVP Ada · 80', dpsHtml: pvp.dpsHtml });
    expect(track.querySelector('.pvp-score')).toBe(score);
    expect(track.querySelector('.pvp-dps-live')).toBe(dps);
    expect(score?.textContent).toBe('2–1');
    expect(dps?.textContent).toBe('MVP Ada · 80');
    expect(dps?.getAttribute('title')).toBe('Top ally DPS');
  });
});

describe('commitPaneHtml', () => {
  const before = `<div class="pane-inner scroll"><div class="res-bar currency-strip"><span class="res"><img class="safe-img" alt="" /><b>12</b></span><span class="res res-keys"><span class="keys-count">3/5</span><small class="keys-regen">2m</small></span></div><label>Clan name<input id="clan-name" maxlength="24" /></label><div class="lb-rows"><span class="row">A</span></div></div>`;
  const after = before.replace('>12<', '>18<').replace('>2m<', '>1m<');

  it('leaves the pane alone when the markup is unchanged', () => {
    const pane = document.createElement('section');
    pane.innerHTML = before;
    const inner = pane.firstElementChild;
    expect(commitPaneHtml(pane, before, { previous: before, keepScroll: true, resetScroll: false })).toBe('unchanged');
    expect(pane.firstElementChild).toBe(inner);
  });

  it('patches resource chips in place and keeps scroll, focus, input, images, and the tutorial plaque', () => {
    const pane = document.createElement('section');
    pane.id = 'pane';
    document.body.appendChild(pane);
    pane.innerHTML = before;
    const coach = document.createElement('div');
    coach.id = 'tut-coach';
    coach.textContent = 'Your steel is at camp.';
    pane.insertBefore(coach, pane.firstChild);
    const img = pane.querySelector('img');
    const input = pane.querySelector('input') as HTMLInputElement;
    input.value = 'Nightscar Wolves';
    input.focus();
    const scroller = pane.querySelector('.pane-inner.scroll') as HTMLElement;
    const board = pane.querySelector('.lb-rows') as HTMLElement;
    scroller.scrollTop = 48;
    board.scrollTop = 16;

    const action = commitPaneHtml(pane, after, { previous: before, keepScroll: true, resetScroll: false });

    expect(action).toBe('patched');
    expect(pane.querySelector('b')?.textContent).toBe('18');
    expect(pane.querySelector('.keys-regen')?.textContent).toBe('1m');
    expect(pane.querySelector('img')).toBe(img);
    expect(pane.querySelector('input')).toBe(input);
    expect(input.value).toBe('Nightscar Wolves');
    expect(document.activeElement).toBe(input);
    expect(scroller.scrollTop).toBe(48);
    expect(board.scrollTop).toBe(16);
    expect(pane.querySelector('#tut-coach')).toBe(coach);
    expect(coach.textContent).toBe('Your steel is at camp.');
    pane.remove();
  });

  it('replaces the pane when structure changes and restores scroll position', () => {
    const pane = document.createElement('section');
    pane.innerHTML = before;
    const scroller = pane.querySelector('.pane-inner.scroll') as HTMLElement;
    scroller.scrollTop = 30;
    const next = before.replace('</label>', '</label><button type="button" class="svc">Arsenal</button>');
    const action = commitPaneHtml(pane, next, { previous: before, keepScroll: true, resetScroll: false });
    expect(action).toBe('replaced');
    expect(pane.querySelector('.svc')?.textContent).toBe('Arsenal');
    expect((pane.querySelector('.pane-inner.scroll') as HTMLElement).scrollTop).toBe(30);
  });

  it('keeps the tutorial plaque across a structural replace', () => {
    const pane = document.createElement('section');
    pane.innerHTML = before;
    const coach = document.createElement('div');
    coach.id = 'tut-coach';
    pane.insertBefore(coach, pane.firstChild);
    const next = `${before}<p class="extra">more</p>`;
    commitPaneHtml(pane, next, { previous: before, keepScroll: false, resetScroll: false });
    expect(pane.querySelector('#tut-coach')).toBe(coach);
    expect(pane.querySelector('.extra')?.textContent).toBe('more');
  });

  it('patches camp-chest aria-label gold without replacing decoded gear art', () => {
    const pane = document.createElement('section');
    pane.id = 'pane';
    document.body.appendChild(pane);
    const gear = `<div class="pane-inner scroll"><div class="gear-grid"><button class="slot r-rare" data-slot="weapon"><img class="safe-img" data-src="/assets/icons/gear-a/weapon.webp" alt="" /><span class="lv">Lv.4</span></button></div><button type="button" class="chest-chip ready" data-action="camp-chest" aria-label="Camp chest, 24 gold" title="Camp chest"><b>24</b></button></div>`;
    const next = gear.replaceAll('24', '27');
    pane.innerHTML = gear;
    const img = pane.querySelector('img') as HTMLImageElement;
    img.dataset.ok = '1';
    img.setAttribute('src', '/assets/icons/gear-a/weapon.webp');
    const slot = pane.querySelector('.slot');

    const action = commitPaneHtml(pane, next, { previous: gear, keepScroll: true, resetScroll: false });

    expect(action).toBe('patched');
    expect(pane.querySelector('img')).toBe(img);
    expect(pane.querySelector('.slot')).toBe(slot);
    expect(img.dataset.ok).toBe('1');
    expect(img.getAttribute('src')).toBe('/assets/icons/gear-a/weapon.webp');
    expect(pane.querySelector('.chest-chip')?.getAttribute('aria-label')).toBe('Camp chest, 27 gold');
    expect(pane.querySelector('.chest-chip b')?.textContent).toBe('27');
    pane.remove();
  });
});
