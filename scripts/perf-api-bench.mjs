/**
 * Before/after EXPLAIN ANALYZE for the API read path.
 * Applies migrations 001–009, seeds thousands of rows, measures the old
 * statements, then applies 010 and measures the new statements.
 *
 *   node scripts/perf-api-bench.mjs [out.json]
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const CLANS = 4000;
const SAVES = 5000;
const MATCHES = 4000;
const QUEUE = 800;
const ROSTER = JSON.stringify({ fighters: ['w', 'm', 'r', 'g'], note: 'x'.repeat(1500) });
const PLAYER = 'player-poll';

const boardSql = `select season_id, clan_code, clan_name, wins, losses, tokens, members, humans, updated_at
  from clan_results
  where season_id = $1
  order by (wins * 100 + tokens + members * 8 + humans * 40 - losses * 12) desc,
           clan_name asc nulls last,
           clan_code asc
  limit $2`;

const guestSql = `select count(*) as n from saves where owner_key like 'ac:%'`;

const readyOrSql = `select id, seed, bracket, band_label,
    team_a_user_id, team_b_user_id,
    team_a_clan_code, team_b_clan_code,
    team_a_clan_name, team_b_clan_name,
    team_a_roster, team_b_roster,
    team_a_team_cp, team_b_team_cp,
    status, created_at
  from matches
  where status = 'ready'
    and (team_a_user_id = $1 or team_b_user_id = $1)
  order by created_at desc
  limit 1`;

const readyUnionSql = `select id, seed, bracket, band_label,
    team_a_user_id, team_b_user_id,
    team_a_clan_code, team_b_clan_code,
    team_a_clan_name, team_b_clan_name,
    team_a_roster, team_b_roster,
    team_a_team_cp, team_b_team_cp,
    status, created_at
  from (
    (
      select id, seed, bracket, band_label,
        team_a_user_id, team_b_user_id,
        team_a_clan_code, team_b_clan_code,
        team_a_clan_name, team_b_clan_name,
        team_a_roster, team_b_roster,
        team_a_team_cp, team_b_team_cp,
        status, created_at
      from matches
      where status = 'ready' and team_a_user_id = $1
      order by created_at desc
      limit 1
    )
    union all
    (
      select id, seed, bracket, band_label,
        team_a_user_id, team_b_user_id,
        team_a_clan_code, team_b_clan_code,
        team_a_clan_name, team_b_clan_name,
        team_a_roster, team_b_roster,
        team_a_team_cp, team_b_team_cp,
        status, created_at
      from matches
      where status = 'ready' and team_b_user_id = $1
      order by created_at desc
      limit 1
    )
  ) ready
  order by created_at desc
  limit 1`;

const peersFatSql = `select id, user_id, clan_code, clan_name, team_cp, avg_cp, bracket,
    challenge_up, at_top, roster_json, season_id, created_at
  from match_queue
  where bracket = $1 and user_id <> $2 and clan_code <> $3
  order by created_at asc
  limit 40`;

const peersThinSql = `select id, user_id, clan_code, clan_name, team_cp, avg_cp, bracket,
    challenge_up, at_top, season_id, created_at
  from match_queue
  where bracket = $1 and user_id <> $2 and clan_code <> $3
  order by created_at asc
  limit 40`;

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function planText(rows) {
  return rows.map((row) => row['QUERY PLAN'] ?? Object.values(row)[0] ?? '').join('\n');
}

function planTimeMs(text) {
  const match = text.match(/Execution Time: ([0-9.]+) ms/);
  return match ? Number(match[1]) : null;
}

async function explain(db, sql, params) {
  const rows = (await db.query(`explain (analyze, buffers) ${sql}`, params)).rows;
  const text = planText(rows);
  return { text, executionMs: planTimeMs(text) };
}

async function timeQuery(db, sql, params, runs = 7) {
  const samples = [];
  for (let i = 0; i < runs; i += 1) {
    const start = performance.now();
    await db.query(sql, params);
    samples.push(performance.now() - start);
  }
  return { medianMs: Number(median(samples).toFixed(3)), samples: samples.map((n) => Number(n.toFixed(3))) };
}

async function payloadBytes(db, sql, params) {
  const wrapped = `select coalesce(sum(octet_length(row_to_json(t)::text)), 0)::int as bytes, count(*)::int as rows from (${sql}) t`;
  const row = (await db.query(wrapped, params)).rows[0];
  return { bytes: Number(row.bytes), rows: Number(row.rows) };
}

async function applyMigrations(db, files) {
  for (const file of files) {
    await db.exec(await readFile(`migrations/${file}`, 'utf8'));
  }
}

async function seed(db) {
  await db.exec(`
    insert into clan_results (season_id, clan_code, clan_name, wins, losses, tokens, members, humans)
    select 1,
           'C' || lpad(i::text, 5, '0'),
           case when i % 17 = 0 then null else 'Clan ' || i::text end,
           (i * 3) % 80,
           (i * 5) % 40,
           (i * 11) % 500,
           (i % 25) + 1,
           i % 8
    from generate_series(1, ${CLANS}) as i;

    insert into saves (owner_key, payload, schema_version)
    select case when i % 5 = 0 then 'user:' || i::text else 'ac:' || md5(i::text) end,
           '{"v":1}',
           3
    from generate_series(1, ${SAVES}) as i;

    insert into matches (
      id, seed, bracket, band_label,
      team_a_user_id, team_b_user_id,
      team_a_clan_code, team_b_clan_code,
      team_a_clan_name, team_b_clan_name,
      team_a_roster, team_b_roster,
      team_a_team_cp, team_b_team_cp,
      status, created_at
    )
    select 'hist-' || i::text,
           1,
           'veteran',
           'band',
           'other-a-' || i::text,
           'other-b-' || i::text,
           'CA' || i::text,
           'CB' || i::text,
           'Other A',
           'Other B',
           '[]',
           '[]',
           1000,
           1000,
           'ready',
           now() - (i::text || ' seconds')::interval
    from generate_series(1, ${MATCHES}) as i;

    insert into matches (
      id, seed, bracket, band_label,
      team_a_user_id, team_b_user_id,
      team_a_clan_code, team_b_clan_code,
      team_a_clan_name, team_b_clan_name,
      team_a_roster, team_b_roster,
      team_a_team_cp, team_b_team_cp,
      status, created_at
    ) values (
      'ready-live', 7, 'veteran', 'band',
      'someone-else', '${PLAYER}',
      'CLANB', 'CLANA', 'Bravo', 'Alpha',
      '${ROSTER.replaceAll("'", "''")}', '${ROSTER.replaceAll("'", "''")}',
      1100, 1000, 'ready', now()
    );

    insert into matches (
      id, seed, bracket, band_label,
      team_a_user_id, team_b_user_id,
      team_a_clan_code, team_b_clan_code,
      team_a_clan_name, team_b_clan_name,
      team_a_roster, team_b_roster,
      team_a_team_cp, team_b_team_cp,
      status, created_at
    )
    select 'past-' || i::text,
           1, 'veteran', 'band',
           '${PLAYER}',
           'past-b-' || i::text,
           'CLANA',
           'CP' || i::text,
           'Alpha',
           'Past',
           '[]', '[]',
           1000, 1000,
           'reported',
           now() - ((i + 10)::text || ' seconds')::interval
    from generate_series(1, 2000) as i;

    insert into match_queue (
      id, user_id, clan_code, clan_name, team_cp, avg_cp, bracket,
      challenge_up, at_top, roster_json, season_id, created_at
    )
    select 'q-' || i::text,
           'qu-' || i::text,
           'QC' || i::text,
           'Queue ' || i::text,
           1000,
           250,
           'veteran',
           false,
           false,
           '${ROSTER.replaceAll("'", "''")}',
           1,
           now() - (i::text || ' seconds')::interval
    from generate_series(1, ${QUEUE}) as i;

    insert into match_queue (
      id, user_id, clan_code, clan_name, team_cp, avg_cp, bracket,
      challenge_up, at_top, roster_json, season_id, created_at
    ) values (
      'q-player', '${PLAYER}', 'CLANA', 'Alpha', 1000, 250, 'veteran',
      false, false, '${ROSTER.replaceAll("'", "''")}', 1, now()
    );
  `);
  await db.exec('vacuum analyze clan_results, saves, matches, match_queue');
}

async function measure(db, label) {
  const boardPlan = await explain(db, boardSql, [1, 100]);
  const guestPlan = await explain(db, label === 'before' ? guestSql : `select n from save_counters where key = 'guest_ac'`, []);
  const readyPlan = await explain(db, label === 'before' ? readyOrSql : readyUnionSql, [PLAYER]);
  const peerSql = label === 'before' ? peersFatSql : peersThinSql;
  const peerPlan = await explain(db, peerSql, ['veteran', PLAYER, 'CLANA']);
  const boardTime = await timeQuery(db, boardSql, [1, 100]);
  const guestTime = await timeQuery(
    db,
    label === 'before' ? guestSql : `select n from save_counters where key = 'guest_ac'`,
    [],
  );
  const readyTime = await timeQuery(db, label === 'before' ? readyOrSql : readyUnionSql, [PLAYER]);
  const peerTime = await timeQuery(db, peerSql, ['veteran', PLAYER, 'CLANA']);
  const peerPayload = await payloadBytes(db, peerSql, ['veteran', PLAYER, 'CLANA']);

  let poll;
  if (label === 'before') {
    const steps = [
      ['ready', readyOrSql, [PLAYER]],
      ['ticket', `select id, user_id, clan_code, clan_name, team_cp, avg_cp, bracket, challenge_up, at_top, roster_json, season_id, created_at from match_queue where user_id = $1 limit 1`, [PLAYER]],
      ['peers', peersFatSql, ['veteran', PLAYER, 'CLANA']],
      ['ticket-again', `select id, user_id, created_at, bracket from match_queue where user_id = $1 limit 1`, [PLAYER]],
    ];
    const samples = [];
    for (let i = 0; i < 7; i += 1) {
      const start = performance.now();
      for (const [, sql, params] of steps) await db.query(sql, params);
      samples.push(performance.now() - start);
    }
    poll = { roundTrips: steps.length, medianMs: Number(median(samples).toFixed(3)), steps: steps.map(([name]) => name) };
  } else {
    const snapshot = `with ready_side as (
      (select id, created_at from matches where status = 'ready' and team_a_user_id = $1 order by created_at desc limit 1)
      union all
      (select id, created_at from matches where status = 'ready' and team_b_user_id = $1 order by created_at desc limit 1)
    ),
    best_ready as (select * from ready_side order by created_at desc limit 1),
    mine as (
      select id, user_id, clan_code, clan_name, team_cp, avg_cp, bracket, challenge_up, at_top, roster_json, season_id, created_at
      from match_queue where user_id = $1 limit 1
    ),
    peers as (
      select q.id, q.user_id, q.clan_code, q.clan_name, q.team_cp, q.avg_cp, q.bracket, q.challenge_up, q.at_top, q.season_id, q.created_at
      from match_queue q
      where q.bracket = (select bracket from mine)
        and q.user_id <> (select user_id from mine)
        and q.clan_code <> (select clan_code from mine)
      order by q.created_at asc
      limit 40
    )
    select
      (select row_to_json(best_ready) from best_ready) as ready,
      (select row_to_json(mine) from mine) as mine,
      coalesce((select json_agg(peers_json order by peers_created) from (
        select row_to_json(peers) as peers_json, created_at as peers_created from peers
      ) s), '[]'::json) as peers`;
    const samples = [];
    for (let i = 0; i < 7; i += 1) {
      const start = performance.now();
      await db.query(snapshot, [PLAYER]);
      samples.push(performance.now() - start);
    }
    const snapPlan = await explain(db, snapshot, [PLAYER]);
    poll = {
      roundTrips: 1,
      medianMs: Number(median(samples).toFixed(3)),
      executionMs: snapPlan.executionMs,
      plan: snapPlan.text,
    };
  }

  const order = (await db.query(
    `select clan_code from (${boardSql}) listed`,
    [1, 100],
  )).rows.map((row) => row.clan_code);

  return {
    board: {
      plan: boardPlan.text,
      executionMs: boardPlan.executionMs,
      wall: boardTime,
      top: order[0] ?? null,
      bottom: order[order.length - 1] ?? null,
      order,
    },
    guestCount: { plan: guestPlan.text, executionMs: guestPlan.executionMs, wall: guestTime },
    readyMatch: { plan: readyPlan.text, executionMs: readyPlan.executionMs, wall: readyTime },
    peers: { plan: peerPlan.text, executionMs: peerPlan.executionMs, wall: peerTime, payload: peerPayload },
    poll,
  };
}

const files = (await readdir('migrations')).filter((file) => file.endsWith('.sql')).sort();
const beforeFiles = files.filter((file) => file < '010');
const afterFile = files.find((file) => file.startsWith('010'));
if (!afterFile) throw new Error('missing migration 010');

const db = new PGlite();
const version = (await db.query('show server_version')).rows[0].server_version;
await applyMigrations(db, beforeFiles);
await seed(db);
const before = await measure(db, 'before');
const beforeOrder = before.board.order;
await db.exec(await readFile(`migrations/${afterFile}`, 'utf8'));
await db.exec(await readFile(`migrations/${afterFile}`, 'utf8'));
await db.exec('vacuum analyze clan_results, saves, matches, match_queue');
const after = await measure(db, 'after');
const sameOrder = beforeOrder.join('|') === after.board.order.join('|');
delete before.board.order;
delete after.board.order;
const guestBefore = Number((await db.query(guestSql)).rows[0].n);
const guestCounter = Number((await db.query(`select n from save_counters where key = 'guest_ac'`)).rows[0].n);
if (guestCounter !== guestBefore) {
  throw new Error(`guest counter ${guestCounter} != count ${guestBefore}`);
}

const report = {
  engine: `PGlite PostgreSQL ${version}`,
  seed: {
    clans: CLANS,
    saves: SAVES,
    guestSaves: guestBefore,
    readyMatchesForOtherPlayers: MATCHES,
    queueRows: QUEUE + 1,
    rosterBytes: Buffer.byteLength(ROSTER),
  },
  sameTop100Order: sameOrder,
  before,
  after,
};

const out = process.argv[2];
const json = JSON.stringify(report, null, 2);
if (out) await writeFile(out, json);
console.log(json);
