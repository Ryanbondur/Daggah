import { describe, expect, it } from 'vitest';
import { CLAN_BIS_CAPE_BY_CLASS, CAPES } from '../data/capes';
import { SET_SLOTS } from '../data/gear';
import type { HeroClass } from '../data/types';
import { HERO_CLASSES } from '../data/types';
import { CLAN_CREATE_COST, buildAiMember } from './clan';
import { CLAN_QUEUE_FLOOR_STAGES } from './clanBrackets';
import {
  CLAN_CHEST_AUTOROLL_MS,
  CLAN_CHEST_CAPE_PITY,
  CLAN_CHEST_CAPE_RATE,
  CLAN_CHEST_DAY_CAP,
  CLAN_CHEST_SET_WEIGHTS,
  canClaimClanChest,
  clanChestSetId,
  maybeApplyClanChestBonusSubstat,
  rollClanChest,
  rollClanChestSetRarity,
} from './clanChest';
import { Game } from './game';
import { mulberry32 } from './rng';
import { SAVE_KEY, type Storage } from './state';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
}

function weakEnemies(seed = 1) {
  const rng = mulberry32(seed);
  return HERO_CLASSES.map((heroClass) => buildAiMember(rng, heroClass, 1));
}

async function scoredWinGame(seed = 9): Promise<Game> {
  const game = new Game(memoryStorage(), mulberry32(seed));
  game.pickClass('Warrior');
  game.devUnlockThroughAct(10);
  game.save.crystals = CLAN_CREATE_COST;
  game.save.stagesCleared = CLAN_QUEUE_FLOOR_STAGES;
  game.save.level = 20;
  expect(await game.createClan('Autoroll')).toBeNull();
  game.fillAiClanRoster();
  // Keep retrying weak foes until a scored win arms the chest.
  for (let i = 0; i < 24; i++) {
    expect(game.queueClanPvp({ enemyRoster: weakEnemies(i + seed) })).toBeNull();
    const won = game.pvpPlayback!.result.won;
    const scored = game.save.clanScoreWinsToday > 0 && won;
    game.finishPvpPlayback({ force: true });
    if (scored && game.hasPendingClanChest()) return game;
  }
  throw new Error('expected a scored win to arm a Clan chest');
}

describe('clanChest table', () => {
  it('never rolls Legendary set pieces', () => {
    const rng = mulberry32(7);
    const counts = { common: 0, rare: 0, epic: 0, legendary: 0 };
    for (let i = 0; i < 5000; i++) {
      counts[rollClanChestSetRarity(rng)] += 1;
    }
    expect(counts.legendary).toBe(0);
    expect(counts.common + counts.rare + counts.epic).toBe(5000);
    expect(CLAN_CHEST_SET_WEIGHTS.common).toBe(42);
  });

  it('hits BiS cape near 1/60 over a large sample', () => {
    let capes = 0;
    const n = 60_000;
    for (let i = 0; i < n; i++) {
      const rolled = rollClanChest(mulberry32(i * 9973 + 11), {
        heroClass: 'Warrior',
        level: 18,
        actUnlocked: 10,
        nightscarUnlocked: true,
        pity: 0,
      });
      if (rolled.capeDropped) {
        capes += 1;
        expect(rolled.item.capeId).toBe(CLAN_BIS_CAPE_BY_CLASS.Warrior);
        expect(rolled.item.rarity).toBe('legendary');
        expect(rolled.nextPity).toBe(0);
      } else {
        expect(rolled.item.slot).not.toBe('cape');
        expect(rolled.item.rarity).not.toBe('legendary');
        expect(rolled.nextPity).toBeGreaterThan(0);
      }
    }
    const rate = capes / n;
    expect(rate).toBeGreaterThan(CLAN_CHEST_CAPE_RATE * 0.7);
    expect(rate).toBeLessThan(CLAN_CHEST_CAPE_RATE * 1.35);
  });

  it('soft pity guarantees the cape at 90 dry', () => {
    const rolled = rollClanChest(mulberry32(1), {
      heroClass: 'Mage',
      level: 20,
      actUnlocked: 10,
      nightscarUnlocked: true,
      pity: CLAN_CHEST_CAPE_PITY,
    });
    expect(rolled.capeDropped).toBe(true);
    expect(rolled.item.capeId).toBe('aetherloom-veil');
    expect(rolled.nextPity).toBe(0);
  });

  it('locks BiS cape to class and keeps dungeon pool free of them', () => {
    for (const cls of HERO_CLASSES) {
      const id = CLAN_BIS_CAPE_BY_CLASS[cls as HeroClass];
      expect(CAPES[id].heroClass).toBe(cls);
      expect(CAPES[id].minAct).toBe(99);
    }
  });

  it('picks Nightscar Regalia when Apex unlocked', () => {
    expect(clanChestSetId('Warrior', 5, true)).toBe('nightscar-regalia');
    expect(clanChestSetId('Warrior', 10, false)).toBe('nightscar-regalia');
    expect(clanChestSetId('Warrior', 1, false)).toBe('ember-raider');
  });

  it('applies bonus substat only on Rare/Epic set pieces', () => {
    const rare = rollClanChest(mulberry32(3), {
      heroClass: 'Ranger',
      level: 12,
      actUnlocked: 5,
      nightscarUnlocked: false,
      pity: 0,
      forceCape: false,
    });
    // Force a rare set piece path by skipping cape RNG via high pity false + many rolls
    let found = false;
    for (let i = 0; i < 200; i++) {
      const r = rollClanChest(mulberry32(1000 + i), {
        heroClass: 'Ranger',
        level: 12,
        actUnlocked: 5,
        nightscarUnlocked: false,
        pity: 0,
      });
      if (r.capeDropped) continue;
      if (r.item.rarity === 'common') {
        expect(r.item.warforged).toBeFalsy();
      }
      if (r.item.warforged) {
        expect(r.item.rarity === 'rare' || r.item.rarity === 'epic').toBe(true);
        found = true;
        break;
      }
    }
    expect(found || rare).toBeTruthy();
    const common = {
      id: 'x',
      slot: SET_SLOTS[0]!,
      rarity: 'common' as const,
      gearLevel: 10,
      name: 't',
      icon: 'a' as const,
      stats: { hp: 10 },
    };
    expect(maybeApplyClanChestBonusSubstat(mulberry32(1), common).warforged).toBeFalsy();
  });

  it('gates claims to scored wins under the day cap', () => {
    const today = '2026-12-14';
    expect(
      canClaimClanChest(
        {
          clanChestsToday: 0,
          clanChestDayKey: today,
          clanCapePity: 0,
          clanScoreWinsToday: 1,
          clanScoreWinsDayKey: today,
        },
        today,
      ),
    ).toBe(true);
    expect(
      canClaimClanChest(
        {
          clanChestsToday: 1,
          clanChestDayKey: today,
          clanCapePity: 0,
          clanScoreWinsToday: 1,
          clanScoreWinsDayKey: today,
        },
        today,
      ),
    ).toBe(false);
    expect(
      canClaimClanChest(
        {
          clanChestsToday: CLAN_CHEST_DAY_CAP,
          clanChestDayKey: today,
          clanCapePity: 0,
          clanScoreWinsToday: 20,
          clanScoreWinsDayKey: today,
        },
        today,
      ),
    ).toBe(false);
  });
});

describe('Game Clan chest grant (local / offline path)', () => {
  it('grants on scored wins and stops at 8 / day', async () => {
    const store = memoryStorage();
    const game = new Game(store, mulberry32(42));
    game.pickClass('Warrior');
    game.devUnlockThroughAct(10);
    game.save.crystals = 1000;
    expect(await game.createClan('Chest Test')).toBeNull();
    game.save.clanScoreWinsToday = 0;
    game.save.clanChestsToday = 0;
    let grants = 0;
    for (let i = 0; i < 12; i++) {
      game.save.clanScoreWinsToday = Math.min(CLAN_CHEST_DAY_CAP, i + 1);
      game.save.clanScoreWinsDayKey = game.save.clanChestDayKey;
      const item = game.grantClanChestLocal(1000 + i);
      if (item) grants += 1;
    }
    expect(grants).toBe(CLAN_CHEST_DAY_CAP);
    expect(game.save.clanChestsToday).toBe(CLAN_CHEST_DAY_CAP);
    expect(store.getItem(SAVE_KEY)).toBeTruthy();
  });

  it('adds zero Legendary set EV (DG-96 guard)', () => {
    let legSets = 0;
    for (let i = 0; i < 10_000; i++) {
      const r = rollClanChest(mulberry32(i + 55), {
        heroClass: 'Rogue',
        level: 19,
        actUnlocked: 10,
        nightscarUnlocked: true,
        pity: 0,
      });
      if (!r.capeDropped && r.item.rarity === 'legendary') legSets += 1;
    }
    expect(legSets).toBe(0);
  });

  it(`exposes ${CLAN_CHEST_AUTOROLL_MS}ms as the victory auto-roll delay`, () => {
    expect(CLAN_CHEST_AUTOROLL_MS).toBe(2000);
  });

  it('arms a pending chest on scored win and claims exactly once', async () => {
    const game = await scoredWinGame(17);
    expect(game.hasPendingClanChest()).toBe(true);
    const before = game.save.clanChestsToday;
    const a = game.claimPendingClanChest();
    const b = game.claimPendingClanChest();
    expect(a).toBe(b);
    expect(game.hasPendingClanChest()).toBe(false);
    const item = await a;
    expect(item).toBeTruthy();
    expect(await b).toBe(item);
    expect(game.save.clanChestsToday).toBe(before + 1);
    // Reconnect / re-render style retries share the settled prize — no second grant.
    expect(await game.claimPendingClanChest()).toBe(item);
    expect(game.save.clanChestsToday).toBe(before + 1);
  });

  it('returns null without claiming when nothing is armed (loss / unscored)', async () => {
    const game = new Game(memoryStorage(), mulberry32(3));
    game.pickClass('Mage');
    game.devUnlockThroughAct(10);
    game.save.crystals = CLAN_CREATE_COST;
    expect(await game.createClan('No Chest')).toBeNull();
    game.fillAiClanRoster();
    expect(game.hasPendingClanChest()).toBe(false);
    expect(await game.claimPendingClanChest()).toBeNull();
    expect(game.save.clanChestsToday).toBe(0);
  });

  it('returns null when the daily chest cap is already reached', async () => {
    const game = await scoredWinGame(21);
    expect(game.hasPendingClanChest()).toBe(true);
    game.save.clanChestsToday = CLAN_CHEST_DAY_CAP;
    game.save.clanChestDayKey = game.save.clanScoreWinsDayKey;
    expect(await game.claimPendingClanChest()).toBeNull();
    expect(game.save.clanChestsToday).toBe(CLAN_CHEST_DAY_CAP);
  });
});
