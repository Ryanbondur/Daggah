import { describe, expect, it } from 'vitest';
import { PVP_LANE_ORDER } from '../data/types';
import {
  buildAiMember,
  candidatesForClass,
  createClan,
  fillAiRoster,
  pickQueueRoster,
} from './clan';
import { Game } from './game';
import { mulberry32 } from './rng';
import type { Storage } from './state';
import { defaultSave, loadSaveFromRaw } from './state';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

describe('class seat pick', () => {
  it('defaults to strongest and honors a seat override', () => {
    const rng = mulberry32(4);
    const clan = createClan(rng, 'Seats', {
      humanId: 'p',
      name: 'You',
      heroClass: 'Warrior',
      level: 12,
      cp: 900,
      loadout: [],
      primary: null,
    });
    clan.members.push(...fillAiRoster(clan, rng, 12));
    const mageA = buildAiMember(rng, 'Mage', 12, 'member', 'scaled');
    const mageB = buildAiMember(rng, 'Mage', 12, 'member', 'scaled');
    mageA.name = 'High Mage';
    mageA.cp = 2000;
    mageA.id = 'mage_hi';
    mageB.name = 'Low Mage';
    mageB.cp = 500;
    mageB.id = 'mage_lo';
    clan.members = clan.members.filter((m) => m.heroClass !== 'Mage');
    clan.members.push(mageA, mageB);

    const pool = candidatesForClass(clan.members, 'Mage');
    expect(pool.map((m) => m.id)).toEqual(['mage_hi', 'mage_lo']);

    const def = pickQueueRoster(clan.members, 'Warrior')!;
    expect(def.find((m) => m.heroClass === 'Mage')!.id).toBe('mage_hi');

    const swapped = pickQueueRoster(clan.members, 'Warrior', { Mage: 'mage_lo' })!;
    expect(swapped.find((m) => m.heroClass === 'Mage')!.id).toBe('mage_lo');
    expect(swapped.map((m) => m.heroClass)).toEqual([...PVP_LANE_ORDER]);
  });

  it('setQueueSeat swaps and clears when strongest is chosen', () => {
    const game = new Game(memoryStorage(), mulberry32(8));
    game.pickClass('Warrior');
    game.save.stagesCleared = 15;
    game.save.clan = createClan(mulberry32(8), 'Hall', {
      humanId: 'p',
      name: 'You',
      heroClass: 'Warrior',
      level: 12,
      cp: game.cp,
      loadout: game.save.loadout,
      primary: game.save.primary,
    });
    game.recruitClanRoster();
    const mage = buildAiMember(mulberry32(9), 'Mage', 12, 'member', 'scaled');
    mage.id = 'mage_alt';
    mage.name = 'Alt Mage';
    mage.cp = 1;
    game.save.clan!.members = game.save.clan!.members.filter((m) => m.heroClass !== 'Mage' || m.isPlayer);
    const top = buildAiMember(mulberry32(10), 'Mage', 12, 'member', 'scaled');
    top.id = 'mage_top';
    top.name = 'Top Mage';
    top.cp = 9999;
    game.save.clan!.members.push(top, mage);

    expect(game.setQueueSeat('Mage', 'mage_alt')).toBeNull();
    expect(game.save.queueSeats.Mage).toBe('mage_alt');
    const roster = pickQueueRoster(game.save.clan!.members, 'Warrior', game.save.queueSeats)!;
    expect(roster.find((m) => m.heroClass === 'Mage')!.id).toBe('mage_alt');

    expect(game.setQueueSeat('Mage', 'mage_top')).toBeNull();
    expect(game.save.queueSeats.Mage).toBeUndefined();
  });

  it('migrates missing queueSeats', () => {
    const raw = { ...defaultSave() } as Record<string, unknown>;
    delete raw.queueSeats;
    const loaded = loadSaveFromRaw(JSON.stringify(raw));
    expect(loaded?.queueSeats).toEqual({});
  });
});
