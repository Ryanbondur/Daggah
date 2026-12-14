import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET as boardGet } from '../../api/_lib/clanBoardApi';
import {
  applyVerifiedMatchOutcome,
  clearOwnerSeasonClanBinding,
  clanSeasonScore,
  extractSeasonReport,
  listClanResults,
  rankClanRows,
  upsertSeasonReport,
} from '../../api/_lib/clanBoard';
import { POST as savePost, PUT as savePut } from '../../api/_lib/saveApi';
import { GUEST_SECRET_HEADER } from '../../api/_lib/guestAuth';
import { ACCOUNT_CODE_HEADER } from './owner';
import { sql } from './db';
import { resetPgliteForTests } from './dbPglite';
import { mergeLiveWithLivingAi, mergePlayerOntoBoard } from '../game/clanBoardClient';
import { clanSeasonScore as clientScore } from '../game/clan';
import { csrfTestHeaders } from './csrfTest';

function sampleSave(overrides: Record<string, unknown> = {}) {
  return {
    version: 3,
    heroClass: 'Warrior',
    classPicked: true,
    level: 12,
    xp: 0,
    savedAt: 1_700_000_100_000,
    clanWins: 4,
    clanLosses: 1,
    clanTokens: 85,
    season: { seasonId: 1, startedAt: 1_700_000_000_000 },
    clan: {
      id: 'clan_test',
      name: 'Ashwardens',
      code: 'ASH7',
      members: [
        { id: 'p1', name: 'You', heroClass: 'Warrior', role: 'leader', isPlayer: true, isAi: false },
        { id: 'a1', name: 'Bot', heroClass: 'Mage', role: 'member', isPlayer: false, isAi: true },
        { id: 'a2', name: 'Bot2', heroClass: 'Ranger', role: 'member', isPlayer: false, isAi: true },
        { id: 'a3', name: 'Bot3', heroClass: 'Rogue', role: 'member', isPlayer: false, isAi: true },
      ],
    },
    ...overrides,
  };
}

describe('clan season leaderboard (DG-120)', () => {
  beforeEach(() => {
    resetPgliteForTests();
    process.env.CURSOR_APP_ID = 'daggah-test';
    process.env.CURSOR_APP_IDENTITY_ISSUER = 'https://example.invalid';
  });

  afterEach(() => {
    resetPgliteForTests();
    delete process.env.CURSOR_APP_ID;
    delete process.env.CURSOR_APP_IDENTITY_ISSUER;
  });

  it('keeps client and server score formulas identical', () => {
    expect(clanSeasonScore(5, 2, 40, 8)).toBe(clientScore(5, 2, 40, 8));
    expect(clanSeasonScore(0, 10, 0, 4)).toBe(clientScore(0, 10, 0, 4));
    expect(clanSeasonScore(2, 0, 0, 25, 3)).toBe(clientScore(2, 0, 0, 25, 3));
  });

  it('extracts season report from save payloads', () => {
    const report = extractSeasonReport(sampleSave() as Record<string, unknown>);
    expect(report).toEqual({
      seasonId: 1,
      clanCode: 'ASH7',
      clanName: 'Ashwardens',
      wins: 4,
      losses: 1,
      tokens: 85,
      members: 4,
      humans: 1,
    });
    expect(extractSeasonReport(sampleSave({ clan: null }) as Record<string, unknown>)?.clanCode).toBeNull();
  });

  it('upserts season_stats + clan_results and ranks the board', async () => {
    await upsertSeasonReport('ac:test1', {
      seasonId: 1,
      clanCode: 'ASH7',
      clanName: 'Ashwardens',
      wins: 4,
      losses: 1,
      tokens: 85,
      members: 4,
    });
    await upsertSeasonReport('ac:test2', {
      seasonId: 1,
      clanCode: 'RIME',
      clanName: 'Rime Circle',
      wins: 8,
      losses: 0,
      tokens: 120,
      members: 6,
    });

    const cols = await sql<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_name = 'clan_results' and column_name = any($1)
       order by column_name`,
      [['clan_name', 'humans', 'members', 'tokens']],
    );
    expect(cols.map((c) => c.column_name)).toEqual(['clan_name', 'humans', 'members', 'tokens']);

    const rows = await listClanResults(1);
    expect(rows).toHaveLength(2);
    const ranked = rankClanRows(rows, 'ASH7');
    expect(ranked[0]!.name).toBe('Rime Circle');
    expect(ranked[0]!.rank).toBe(1);
    expect(ranked[1]!.isPlayer).toBe(true);
    expect(ranked[1]!.score).toBe(clanSeasonScore(4, 1, 85, 4));
    expect(ranked[1]!.humans).toBe(0);
  });

  it('ranks a clan with more humans above the same record of fillers', async () => {
    await upsertSeasonReport('ac:bots', {
      seasonId: 3,
      clanCode: 'BOTS1',
      clanName: 'Bot Hall',
      wins: 2,
      losses: 0,
      tokens: 0,
      members: 25,
      humans: 0,
    });
    await upsertSeasonReport('ac:reals', {
      seasonId: 3,
      clanCode: 'REAL1',
      clanName: 'Real Hall',
      wins: 2,
      losses: 0,
      tokens: 0,
      members: 25,
      humans: 4,
    });
    const ranked = rankClanRows(await listClanResults(3), null);
    expect(ranked[0]!.name).toBe('Real Hall');
    expect(ranked[0]!.humans).toBe(4);
    expect(ranked[0]!.score - ranked[1]!.score).toBe(4 * 40);
  });

  it('GET /api/daggah-clan-board returns live standings', async () => {
    await upsertSeasonReport('ac:board', {
      seasonId: 2,
      clanCode: 'VOID',
      clanName: 'Void Lark',
      wins: 3,
      losses: 2,
      tokens: 50,
      members: 5,
    });

    const res = await boardGet(
      new Request('http://localhost/api/daggah-clan-board?seasonId=2&code=VOID', {
        headers: { 'x-forwarded-for': '8.8.8.8' },
      }),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      source: string;
      seasonId: number;
      entries: Array<{ name: string; isPlayer: boolean; rank: number }>;
    };
    expect(body.source).toBe('live');
    expect(body.seasonId).toBe(2);
    expect(body.entries).toHaveLength(1);
    expect(body.entries[0]!.name).toBe('Void Lark');
    expect(body.entries[0]!.isPlayer).toBe(true);
    expect(body.entries[0]!.rank).toBe(1);
  });

  it('rate-limits clan-board GET per IP', async () => {
    const req = () =>
      boardGet(
        new Request('http://localhost/api/daggah-clan-board?seasonId=1', {
          headers: { 'x-forwarded-for': '7.7.7.7' },
        }),
      );
    for (let i = 0; i < 60; i++) expect((await req()).status).toBe(200);
    expect((await req()).status).toBe(429);
  });

  it('cloud save PUT does not trust client clan W/L for the public board', async () => {
    const issued = await savePost(
      new Request('http://localhost/api/daggah-save', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...csrfTestHeaders(), 'x-forwarded-for': '9.1.1.1' },
        body: '{}',
      }),
    );
    expect(issued.status).toBe(200);
    const creds = (await issued.json()) as { accountCode: string; guestSecret: string };
    const put = await savePut(
      new Request('http://localhost/api/daggah-save', {
        method: 'PUT',
        headers: {
          'content-type': 'application/json',
          ...csrfTestHeaders(),
          [ACCOUNT_CODE_HEADER]: creds.accountCode,
          [GUEST_SECRET_HEADER]: creds.guestSecret,
          'x-forwarded-for': '9.1.1.1',
        },
        body: JSON.stringify(sampleSave({ savedAt: 200, clanWins: 999, clanLosses: 0 })),
      }),
    );
    expect(put.status).toBe(204);

    const board = await boardGet(
      new Request('http://localhost/api/daggah-clan-board?seasonId=1&code=ASH7'),
    );
    const body = (await board.json()) as {
      entries: Array<{ name: string; wins: number; isPlayer: boolean }>;
    };
    expect(body.entries.some((e) => e.name === 'Ashwardens' && e.wins === 999)).toBe(false);
    expect(body.entries).toHaveLength(0);
  });

  it('applyVerifiedMatchOutcome increments rather than trusting absolutes', async () => {
    await applyVerifiedMatchOutcome({
      ownerKey: 'u1',
      seasonId: 1,
      clanCode: 'VER1',
      clanName: 'Verified',
      won: true,
      tokenDelta: 20,
      members: 4,
    });
    await applyVerifiedMatchOutcome({
      ownerKey: 'u1',
      seasonId: 1,
      clanCode: 'VER1',
      clanName: 'Verified',
      won: true,
      tokenDelta: 20,
      members: 4,
    });
    const rows = await listClanResults(1);
    const hit = rows.find((r) => r.clan_code === 'VER1');
    expect(hit?.wins).toBe(2);
    expect(hit?.tokens).toBe(40);
  });

  it('rebinding season_stats on clan switch leaves the old clan_results row intact', async () => {
    await applyVerifiedMatchOutcome({
      ownerKey: 'switcher',
      seasonId: 1,
      clanCode: 'OLD1',
      clanName: 'Old Hall',
      won: true,
      tokenDelta: 20,
      members: 4,
    });
    await applyVerifiedMatchOutcome({
      ownerKey: 'switcher',
      seasonId: 1,
      clanCode: 'OLD1',
      clanName: 'Old Hall',
      won: true,
      tokenDelta: 20,
      members: 4,
    });

    await applyVerifiedMatchOutcome({
      ownerKey: 'switcher',
      seasonId: 1,
      clanCode: 'NEW1',
      clanName: 'New Hall',
      won: true,
      tokenDelta: 15,
      members: 5,
    });

    const rows = await listClanResults(1);
    expect(rows.find((r) => r.clan_code === 'OLD1')).toMatchObject({ wins: 2, tokens: 40 });
    expect(rows.find((r) => r.clan_code === 'NEW1')).toMatchObject({ wins: 1, tokens: 15 });

    const stats = await sql<{ clan_code: string | null; wins: number }>(
      `select clan_code, wins from season_stats where owner_key = $1 and season_id = 1`,
      ['switcher'],
    );
    expect(stats[0]).toMatchObject({ clan_code: 'NEW1', wins: 1 });

    await clearOwnerSeasonClanBinding('switcher');
    const cleared = await sql<{ clan_code: string | null; wins: number }>(
      `select clan_code, wins from season_stats where owner_key = $1 and season_id = 1`,
      ['switcher'],
    );
    expect(cleared[0]?.clan_code).toBeNull();
    expect(cleared[0]?.wins).toBe(1); // personal contribution retained; clan link cleared
    expect(rows.find((r) => r.clan_code === 'OLD1')?.wins).toBe(2);
  });

  it('mergePlayerOntoBoard inserts or upgrades the local clan', () => {
    const merged = mergePlayerOntoBoard(
      [
        {
          rank: 1,
          name: 'Rivals',
          score: 500,
          wins: 5,
          members: 4,
          isPlayer: false,
          code: 'RIV1',
        },
      ],
      { name: 'Mine', code: 'MINE', wins: 9, losses: 0, tokens: 10, members: 4 },
    );
    expect(merged[0]!.isPlayer).toBe(true);
    expect(merged[0]!.name).toBe('Mine');
    expect(merged).toHaveLength(2);
  });

  it('mergeLiveWithLivingAi fills a sparse live board with AI dens', () => {
    const live = mergePlayerOntoBoard(
      [
        { rank: 1, name: 'Nameless Clan', score: 602, wins: 1, members: 4, isPlayer: false, code: 'NMLS', losses: 4 },
        { rank: 2, name: 'Champions', score: 185, wins: 0, members: 25, isPlayer: true, code: 'CHMP', losses: 3 },
        { rank: 3, name: 'Clan J6JQ', score: 16, wins: 0, members: 2, isPlayer: false, code: 'J6JQ', losses: 0 },
      ],
      { name: 'Champions', code: 'CHMP', wins: 0, losses: 3, tokens: 0, members: 25 },
    );
    const living = [
      ...live,
      { rank: 0, name: 'Ashen Pact', score: 900, wins: 8, members: 25, isPlayer: false, code: 'ASH1', losses: 2, tokens: 40 },
      { rank: 0, name: 'Spire Hawks', score: 400, wins: 3, members: 25, isPlayer: false, code: 'SPI1', losses: 1, tokens: 20 },
      { rank: 0, name: 'Nameless Clan', score: 50, wins: 0, members: 25, isPlayer: false, code: 'FAKE', losses: 0 }, // name collide
      { rank: 0, name: 'Dup Code', score: 50, wins: 0, members: 25, isPlayer: false, code: 'CHMP', losses: 0 }, // code collide
    ];
    const hybrid = mergeLiveWithLivingAi(live, living);
    expect(hybrid.length).toBe(5); // 3 live + 2 AI (collisions dropped)
    expect(hybrid[0]!.name).toBe('Ashen Pact');
    expect(hybrid.some((e) => e.name === 'Spire Hawks')).toBe(true);
    expect(hybrid.filter((e) => e.name === 'Nameless Clan')).toHaveLength(1);
    expect(hybrid.find((e) => e.isPlayer)?.name).toBe('Champions');
    expect(hybrid.every((e, i) => e.rank === i + 1)).toBe(true);
  });
});
