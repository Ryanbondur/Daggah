import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLAN_CREATE_COST } from './clan';
import { writeAuthSession, type AuthSession } from './authSession';
import {
  PERSIST_DEBOUNCE_MS,
  Game,
} from './game';
import { restoreLivingAiWorld } from './livingAiLedger';
import { seedLivingAiClans, type LivingAiWorld } from './livingAiClans';
import { mulberry32 } from './rng';
import {
  PERSISTED_SAVE_HEADROOM_BYTES,
  SAVE_KEY,
  canonicalSave,
  defaultSave,
  loadSave,
  loadSaveFromRaw,
  toPersistedSave,
  writeSave,
  type Storage,
} from './state';
import { pushCloudSave, scheduleCloudPush } from './cloudSave';

const FIXTURES = resolve(fileURLToPath(new URL('./fixtures', import.meta.url)));

function readFixture(name: string): string {
  return readFileSync(resolve(FIXTURES, name), 'utf8');
}

function memoryStorage(): Storage & { writes: number } {
  const m = new Map<string, string>();
  const store = {
    writes: 0,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.writes += 1;
      m.set(k, v);
    },
    removeItem: (k: string) => {
      m.delete(k);
    },
  };
  return store;
}

function rosterSig(world: LivingAiWorld) {
  return world.clans.map((c) => ({
    id: c.id,
    name: c.name,
    code: c.code,
    played: [c.playedWins, c.playedLosses, c.playedTokens],
    members: c.members.map((m) => [m.id, m.name, m.heroClass, m.level, m.cp, (m.loadout ?? []).join('|')]),
  }));
}

describe('legacy save fixtures', () => {
  it('loads a v1 warrior save without dropping progress', () => {
    const raw = readFixture('legacy-v1.json');
    const loaded = loadSaveFromRaw(raw, 1_700_000_000_000);
    expect(loaded).not.toBeNull();
    expect(loaded!.version).toBe(4);
    expect(loaded!.heroClass).toBe('Warrior');
    expect(loaded!.level).toBe(4);
    expect(loaded!.gold).toBe(37);
    expect(loaded!.crystals).toBe(15);
    expect(loaded!.stagesCleared).toBe(2);
    expect(loaded!.loadout).toContain('cleave');
    expect(loaded!.livingAiWorld).toBeNull();
  });

  it('migrates a guest blob that still contains livingAiWorld', () => {
    const raw = readFixture('legacy-guest-ai.json');
    const loaded = loadSaveFromRaw(raw, 1_700_000_000_000)!;
    expect(loaded.heroClass).toBe('Rogue');
    expect(loaded.level).toBe(6);
    expect(loaded.gold).toBe(88);
    expect(loaded.clanWins).toBe(1);
    expect(loaded.clanScoreWinsToday).toBe(1);
    expect(loaded.crystalKeysBoughtToday).toBe(2);
    expect(loaded.nightscarPity).toBe(2);
    expect(loaded.season.seasonId).toBe(3);
    expect(loaded.season.startedAt).toBe(1700000000000);
    expect(loaded.season.endsAt).toBe(1702592000000);
    expect(loaded.livingAiWorld).toBeNull();
    expect(loaded.livingAiLedger?.legacy).toBe(true);
    expect(loaded.livingAiLedger?.clans.find((c) => c.code === 'MIRE01')?.playedWins).toBe(3);
    expect(loaded.livingAiLedger?.activity.some((a) => a.kind === 'vs-player')).toBe(true);

    const store = memoryStorage();
    writeSave(store, loaded, 1_700_000_000_900);
    const slim = store.getItem(SAVE_KEY)!;
    expect(slim).not.toMatch(/"livingAiWorld"\s*:\s*\{/);
    expect(slim.length).toBeLessThan(PERSISTED_SAVE_HEADROOM_BYTES);

    const again = loadSaveFromRaw(slim, 1_700_000_000_900)!;
    const day = 4;
    const a = restoreLivingAiWorld(again.livingAiLedger!, day, 1_700_000_000_900);
    const b = restoreLivingAiWorld(again.livingAiLedger!, day, 1_700_000_009_000);
    expect(rosterSig(a)).toEqual(rosterSig(b));
    const fang = a.clans.find((c) => c.code === 'MIRE01')!;
    expect(fang.name).toBe('Mire Fang');
    expect(fang.playedWins).toBe(3);
    expect(fang.playedLosses).toBe(1);
    expect(fang.playedTokens).toBe(65);
    expect(fang.members.length).toBeGreaterThan(4);
    expect(a.activity.some((row) => row.kind === 'vs-player' && row.loserName === 'Mire Fang')).toBe(true);
  });

  it('migrates a signed-in save and keeps the clan record', () => {
    const raw = readFixture('legacy-signed-in.json');
    const loaded = loadSaveFromRaw(raw, 1_700_000_010_000)!;
    expect(loaded.clanHumanId).toBe('human_signed_in');
    expect(loaded.clan?.code).toBe('HOME01');
    expect(loaded.clan?.name).toBe('Home Clan');
    expect(loaded.clan?.wins).toBe(6);
    expect(loaded.clan?.losses).toBe(1);
    expect(loaded.clan?.tokens).toBe(90);
    expect(loaded.clanWins).toBe(6);
    expect(loaded.clanScoreWins).toBe(5);
    expect(loaded.clanScoreWinsToday).toBe(2);
    expect(loaded.crystalKeysBoughtToday).toBe(3);
    expect(loaded.gold).toBe(220);
    expect(loaded.season.seasonId).toBe(3);
    expect(loaded.livingAiWorld).toBeNull();
    const bone = loaded.livingAiLedger?.clans.find((c) => c.id === 'ai_signed_a');
    expect(bone?.playedWins).toBe(2);
    expect(bone?.code).toBe('BONE11');

    const store = memoryStorage();
    store.setItem(SAVE_KEY, raw);
    const fromDisk = loadSave(store, 1_700_000_010_000);
    expect(fromDisk.clan?.wins).toBe(6);
    expect(fromDisk.level).toBe(8);
    const rewritten = store.getItem(SAVE_KEY)!;
    expect(rewritten).not.toMatch(/"livingAiWorld"\s*:\s*\{/);
    const second = loadSave(memoryStorageFrom(rewritten), 1_700_000_010_100);
    expect(second.clan?.code).toBe('HOME01');
    expect(second.clan?.wins).toBe(6);
    expect(second.livingAiLedger?.clans.find((c) => c.code === 'BONE11')?.playedWins).toBe(2);
  });
});

function memoryStorageFrom(raw: string): Storage {
  const store = memoryStorage();
  store.setItem(SAVE_KEY, raw);
  store.writes = 0;
  return store;
}

describe('living AI diet', () => {
  it('keeps a fresh world identical across reload and under the cloud cap', () => {
    const store = memoryStorage();
    const game = new Game(store, mulberry32(42));
    game.pickClass('Warrior');
    const world = game.ensureLivingAiWorld();
    expect(world.clans.length).toBe(28);
    const before = rosterSig(world);
    game.persist();
    const slim = store.getItem(SAVE_KEY)!;
    expect(slim).not.toMatch(/"livingAiWorld"\s*:\s*\{/);
    expect(slim.length).toBeLessThan(PERSISTED_SAVE_HEADROOM_BYTES);
    const again = new Game(store, mulberry32(99));
    const restored = again.ensureLivingAiWorld();
    expect(rosterSig(restored)).toEqual(before);
  });

  it('keeps AI fight results on the clan and on the rival after reload', async () => {
    const store = memoryStorage();
    const game = new Game(store, mulberry32(55));
    game.pickClass('Mage');
    game.save.crystals = CLAN_CREATE_COST;
    game.save.stagesCleared = 15;
    expect(await game.createClan('Players')).toBeNull();
    expect(game.fillAiClanRoster()).toBeNull();
    const beforeWins = game.save.clanWins;
    const beforeHall = game.save.clan!.wins ?? 0;
    expect(game.queuePractice4v4()).toBeNull();
    expect(game.save.clanWins).toBeGreaterThan(beforeWins);
    expect(game.save.clan!.wins ?? 0).toBeGreaterThan(beforeHall);
    const played = game.save.livingAiWorld!.clans.reduce((s, c) => s + c.playedWins + c.playedLosses, 0);
    expect(played).toBeGreaterThan(0);
    const sig = rosterSig(game.save.livingAiWorld!);
    const hallWins = game.save.clan!.wins;
    const personal = game.save.clanWins;
    game.persist();
    const raw = store.getItem(SAVE_KEY)!;
    expect(raw.length).toBeLessThan(PERSISTED_SAVE_HEADROOM_BYTES);
    expect(JSON.parse(raw).livingAiWorld).toBeNull();
    console.log(`SAVE_DIET_MEASURE practice4v4Bytes=${raw.length}`);

    const again = new Game(store, mulberry32(56));
    const world = again.ensureLivingAiWorld();
    expect(rosterSig(world)).toEqual(sig);
    expect(again.save.clanWins).toBe(personal);
    expect(again.save.clan?.wins).toBe(hallWins);
    expect(world.clans.reduce((s, c) => s + c.playedWins + c.playedLosses, 0)).toBe(played);
  });

  it('keeps a claimed dens gone and the replacement clan stable across reload', async () => {
    const store = memoryStorage();
    const game = new Game(store, mulberry32(77));
    game.pickClass('Warrior');
    const world = game.ensureLivingAiWorld();
    const dens = world.clans[0]!;
    const code = dens.code;
    const id = dens.id;
    expect(await game.joinClan(code)).toBeNull();
    game.persist();
    const again = new Game(store, mulberry32(78));
    const restored = again.ensureLivingAiWorld();
    expect(restored.clans.some((c) => c.id === id || c.code === code)).toBe(false);
    expect(restored.clans).toHaveLength(28);
    const ids = restored.clans.map((c) => c.id).sort();
    again.persist();
    const third = new Game(store, mulberry32(79));
    expect(third.save.clan?.code).toBe(code);
    expect(third.ensureLivingAiWorld().clans.map((c) => c.id).sort()).toEqual(ids);
  });

  it('measures the blob we stopped writing', () => {
    const base = defaultSave(1_700_000_000_000);
    base.classPicked = true;
    base.heroClass = 'Warrior';
    base.level = 9;
    base.gold = 1234;
    base.clanWins = 7;
    base.clanScoreWinsToday = 2;
    base.crystalKeysBoughtToday = 1;
    const world = seedLivingAiClans(mulberry32(99), base.season.seasonId, base.level, 1_700_000_000_000, 3);
    world.clans[0]!.playedWins = 4;
    world.clans[0]!.playedLosses = 1;
    const old = { ...base, livingAiWorld: world };
    const t0 = performance.now();
    const raw = JSON.stringify(old);
    const beforeMs = performance.now() - t0;
    expect(raw.length).toBeGreaterThan(1_000_000);

    const loaded = loadSaveFromRaw(raw, 1_700_000_000_000)!;
    expect(loaded.gold).toBe(1234);
    expect(loaded.clanWins).toBe(7);
    expect(loaded.clanScoreWinsToday).toBe(2);
    expect(loaded.crystalKeysBoughtToday).toBe(1);
    expect(loaded.livingAiLedger?.clans.find((c) => c.id === world.clans[0]!.id)?.playedWins).toBe(4);
    const t1 = performance.now();
    let slim = '';
    for (let i = 0; i < 20; i++) slim = JSON.stringify(toPersistedSave(loaded));
    const afterMs = (performance.now() - t1) / 20;
    expect(slim.length).toBeLessThan(PERSISTED_SAVE_HEADROOM_BYTES);
    expect(afterMs).toBeLessThan(beforeMs);
    console.log(
      `SAVE_DIET_MEASURE beforeBytes=${raw.length} afterBytes=${slim.length} beforeStringifyMs=${beforeMs.toFixed(2)} afterStringifyMs=${afterMs.toFixed(3)}`,
    );
  });
});

describe('persist dirty flag', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('does not write when nothing changed, including a 5s tick', () => {
    const store = memoryStorage();
    const game = new Game(store, mulberry32(3));
    game.pickClass('Warrior');
    const writes = store.writes;
    for (let i = 0; i < 12; i++) game.persist();
    expect(store.writes).toBe(writes);
    console.log(`SAVE_DIET_MEASURE idlePersistCalls=12 idleWrites=${store.writes - writes}`);
    expect(canonicalSave(game.save)).toBe(canonicalSave(game.save));
  });

  it('debounces kill gold and flushes on pagehide', () => {
    const listeners = new Map<string, Array<() => void>>();
    const docListeners = new Map<string, Array<() => void>>();
    const doc = {
      hidden: false,
      addEventListener(name: string, fn: () => void) {
        const list = docListeners.get(name) ?? [];
        list.push(fn);
        docListeners.set(name, list);
      },
      removeEventListener() {},
    };
    const win = {
      addEventListener(name: string, fn: () => void) {
        const list = listeners.get(name) ?? [];
        list.push(fn);
        listeners.set(name, list);
      },
      removeEventListener() {},
    };
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', doc);

    const store = memoryStorage();
    const game = new Game(store, mulberry32(8));
    game.pickClass('Warrior');
    game.save.level = 20;
    game.save.xp = 0;
    game.persist();
    const storedGold = JSON.parse(store.getItem(SAVE_KEY)!).gold as number;
    vi.useFakeTimers();
    game.startBattle();
    let steps = 0;
    while (game.save.gold === storedGold && steps < 8000) {
      game.stepSim(0.05);
      steps += 1;
    }
    expect(game.save.gold).toBeGreaterThan(storedGold);
    expect(JSON.parse(store.getItem(SAVE_KEY)!).gold).toBe(storedGold);

    doc.hidden = true;
    for (const fn of docListeners.get('visibilitychange') ?? []) fn();
    expect(JSON.parse(store.getItem(SAVE_KEY)!).gold).toBe(game.save.gold);

    game.save.gold += 9;
    (game as unknown as { queuePersist(): void }).queuePersist();
    expect(JSON.parse(store.getItem(SAVE_KEY)!).gold).not.toBe(game.save.gold);
    vi.advanceTimersByTime(PERSIST_DEBOUNCE_MS);
    expect(JSON.parse(store.getItem(SAVE_KEY)!).gold).toBe(game.save.gold);

    const writes = store.writes;
    for (const fn of listeners.get('pagehide') ?? []) fn();
    expect(store.writes).toBe(writes);
  });
});

describe('cloud put when unlinked', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('skips the PUT for a guest and still pushes a signed-in save', async () => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      return new Response(null, { status: 204 });
    }));
    const store = memoryStorage();
    const game = new Game(store, mulberry32(4));
    game.pickClass('Warrior');
    game.save.gold += 3;
    game.persist();
    vi.useFakeTimers();
    scheduleCloudPush(store, game.save);
    await vi.advanceTimersByTimeAsync(3000);
    expect(calls.filter((c) => c.startsWith('PUT'))).toHaveLength(0);
    const skipped = await pushCloudSave(game.save, store);
    expect(skipped).toEqual({ status: 'skipped', reason: 'not linked' });

    const session: AuthSession = {
      token: 'session-token-0123456789',
      username: 'ryan',
      userId: 'user-1',
    };
    writeAuthSession(store, session);
    game.save.gold += 1;
    game.persist();
    await vi.advanceTimersByTimeAsync(3000);
    const puts = calls.filter((c) => c.startsWith('PUT'));
    expect(puts).toHaveLength(1);
    expect(puts[0]).toContain('/api/daggah-save');
    const body = JSON.parse(String((vi.mocked(fetch).mock.calls.at(-1)?.[1] as RequestInit).body));
    expect(body.livingAiWorld).toBeNull();
    expect(body.gold).toBe(game.save.gold);
    expect(body.heroClass).toBe('Warrior');
  });

  it('pushes the stored clan before enqueue and refuses a newer cloud copy', async () => {
    const order: string[] = [];
    const store = memoryStorage();
    const game = new Game(store, mulberry32(11));
    game.pickClass('Warrior');
    game.save.crystals = CLAN_CREATE_COST;
    game.save.stagesCleared = 15;
    expect(await game.createClan('Queue Clan')).toBeNull();
    expect(game.fillAiClanRoster()).toBeNull();
    writeAuthSession(store, {
      token: 'session-token-0123456789',
      username: 'ryan',
      userId: 'user-1',
    });
    const cloud = defaultSave();
    cloud.savedAt = Date.now() + 60_000;
    cloud.classPicked = true;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      order.push(`${method} ${url}`);
      if (String(url).includes('/api/daggah-save') && method === 'PUT') {
        return new Response(JSON.stringify({ save: cloud, updatedAt: new Date().toISOString() }), {
          status: 409,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ status: 'queued', ticketId: 't1', waitS: 0 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }));
    const result = await game.enqueueLivePvp();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(409);
    expect(order.some((line) => line.startsWith('PUT') && line.includes('/api/daggah-save'))).toBe(true);
    expect(order.some((line) => line.includes('/api/daggah-match'))).toBe(false);
    const put = vi.mocked(fetch).mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'PUT');
    const body = JSON.parse(String((put?.[1] as RequestInit).body));
    expect(body.clan.code).toBe(game.save.clan!.code);
    expect(body.clan.name).toBe('Queue Clan');
    expect(body.livingAiWorld).toBeNull();
  });
});
