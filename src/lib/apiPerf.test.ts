import { readFile } from 'node:fs/promises';
import { beforeEach, describe, expect, it } from 'vitest';
import { listClanResults } from '../../api/_lib/clanBoard';
import {
  inlineSchemaDecision,
  inlineSchemaFingerprint,
  inlineSchemaStatementCount,
  sql,
} from './db';
import { resetPgliteForTests } from './dbPglite';

function rawBoardScore(
  wins: number,
  losses: number,
  tokens: number,
  members: number,
  humans: number,
): number {
  return wins * 100 + tokens + members * 8 + humans * 40 - losses * 12;
}

describe('inline schema guard', () => {
  it('skips the DDL list only when the stored hash matches', async () => {
    const fp = await inlineSchemaFingerprint();
    expect(fp).toMatch(/^[0-9a-f]{64}$/);
    expect(await inlineSchemaFingerprint()).toBe(fp);
    expect(inlineSchemaStatementCount()).toBeGreaterThan(20);
    expect(inlineSchemaDecision(null, fp)).toBe('apply');
    expect(inlineSchemaDecision('', fp)).toBe('apply');
    expect(inlineSchemaDecision('stale', fp)).toBe('apply');
    expect(inlineSchemaDecision(fp, fp)).toBe('skip');
  });
});

describe('migration 010', () => {
  it('is idempotent and does not use CONCURRENTLY', async () => {
    const text = await readFile('migrations/010_api_query_perf.sql', 'utf8');
    const statements = text.replace(/--.*$/gm, '');
    expect(statements).not.toMatch(/concurrently/i);
    const creates = statements.match(/create (unique )?(index|table)/gi) ?? [];
    expect(creates.length).toBeGreaterThanOrEqual(5);
    expect(statements.match(/if not exists/gi)?.length).toBe(creates.length);
    expect(statements).toContain('saves_guest_count_trg');
    expect(statements).toContain('save_counters');
    expect(text).toContain('clan_results_season_board_idx');
    expect(text).toContain('saves_guest_ac_idx');
    expect(text).toContain('matches_ready_team_a_created_idx');
    expect(text).toContain('matches_ready_team_b_created_idx');
    expect(text).toContain("owner_key like 'ac:%'");
    expect(text).toContain('humans * 40');
  });
});

describe('board order and index plans (PGlite)', () => {
  beforeEach(() => {
    resetPgliteForTests();
  });

  it('returns clan rows in the unclamped SQL score order', async () => {
    const rows = [
      { code: 'ZZZZ', name: 'Zulu', wins: 1, losses: 0, tokens: 0, members: 1, humans: 0 },
      { code: 'AAAA', name: 'Alpha', wins: 1, losses: 0, tokens: 0, members: 1, humans: 0 },
      { code: 'NULL', name: null, wins: 3, losses: 0, tokens: 10, members: 4, humans: 1 },
      { code: 'BETA', name: 'Beta', wins: 3, losses: 0, tokens: 10, members: 4, humans: 1 },
      { code: 'NEG1', name: 'Neg', wins: 0, losses: 80, tokens: 0, members: 0, humans: 0 },
      { code: 'HIGH', name: 'High', wins: 9, losses: 1, tokens: 50, members: 8, humans: 2 },
    ];
    for (const row of rows) {
      await sql(
        `insert into clan_results
           (season_id, clan_code, clan_name, wins, losses, tokens, members, humans)
         values (7, $1, $2, $3, $4, $5, $6, $7)`,
        [row.code, row.name, row.wins, row.losses, row.tokens, row.members, row.humans],
      );
    }
    const expected = [...rows].sort((a, b) => {
      const score = rawBoardScore(b.wins, b.losses, b.tokens, b.members, b.humans)
        - rawBoardScore(a.wins, a.losses, a.tokens, a.members, a.humans);
      if (score !== 0) return score;
      if (a.name === b.name) return a.code < b.code ? -1 : 1;
      if (a.name === null) return 1;
      if (b.name === null) return -1;
      return a.name < b.name ? -1 : 1;
    });
    const listed = await listClanResults(7);
    expect(listed.map((row) => row.clan_code)).toEqual(expected.map((row) => row.code));
  });

  it('serves the board sort, guest count, and ready-match lookup from the new indexes', async () => {
    await sql(
      `insert into clan_results (season_id, clan_code, clan_name, wins, losses, tokens, members, humans)
       select 1, 'C' || i::text, 'Clan ' || i::text, (i * 3) % 80, (i * 5) % 40, (i * 11) % 500,
              (i % 25) + 1, (i % 8)
       from generate_series(1, 800) as i`,
    );
    await sql(`analyze clan_results`);
    const board = await explain(
      `select season_id, clan_code, clan_name, wins, losses, tokens, members, humans, updated_at
       from clan_results
       where season_id = $1
       order by (wins * 100 + tokens + members * 8 + humans * 40 - losses * 12) desc,
                clan_name asc nulls last,
                clan_code asc
       limit $2`,
      [1, 100],
    );
    expect(board).toContain('Index Scan using clan_results_season_board_idx');
    expect(board).not.toMatch(/\bSort\b/);

    await sql(`set enable_seqscan = off`);
    await sql(
      `insert into saves (owner_key, payload, schema_version) values ('ac:guest', '{}', 3), ('user:1', '{}', 3)`,
    );
    const guests = await explain(`select count(*) as n from saves where owner_key like 'ac:%'`);
    expect(guests).toContain('saves_guest_ac_idx');

    await sql(`insert into saves (owner_key, payload) values ('ac:one', '{}'), ('user:two', '{}'), ('ac:three', '{}')`);
    await sql(`delete from saves where owner_key = 'ac:one'`);
    const counted = await sql<{ n: number | string }>(
      `select count(*)::int as n from saves where owner_key like 'ac:%'`,
    );
    const counter = await sql<{ n: number | string }>(
      `select n from save_counters where key = 'guest_ac'`,
    );
    expect(Number(counter[0]?.n)).toBe(Number(counted[0]?.n));
    expect(Number(counter[0]?.n)).toBe(2);

    const ready = await explain(
      `select id from (
         (
           select id, created_at from matches
           where status = 'ready' and team_a_user_id = $1
           order by created_at desc
           limit 1
         )
         union all
         (
           select id, created_at from matches
           where status = 'ready' and team_b_user_id = $1
           order by created_at desc
           limit 1
         )
       ) ready
       order by created_at desc
       limit 1`,
      ['user-a'],
    );
    expect(ready).toContain('matches_ready_team_a_created_idx');
    expect(ready).toContain('matches_ready_team_b_created_idx');
  });
});

async function explain(text: string, params: unknown[] = []): Promise<string> {
  const rows = await sql<Record<string, string>>(`explain ${text}`, params);
  return rows.map((row) => Object.values(row).join(' ')).join('\n');
}
