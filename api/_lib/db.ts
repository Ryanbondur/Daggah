// server-only — Postgres via DATABASE_URL using postgres.js (Edge/Node friendly).
// PGlite lives in ./dbPglite.ts (Vite/tests only). No node:fs / `pg` here — those crash
// some hosted runtimes at module load (FUNCTION_INVOCATION_FAILED).

import type postgres from 'postgres';
import { sha256Hex } from './webCrypto';

export type SqlFn = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;

const databaseUrl = process.env.DATABASE_URL?.trim() ?? '';
const hosted = Boolean(process.env.VERCEL || process.env.CURSOR_APP_ID);

let client: ReturnType<typeof postgres> | undefined;
let schemaReady: Promise<void> | undefined;
let localSql: SqlFn | undefined;
let dbEpoch = 0;
let captureSql = false;
const capturedSql: string[] = [];
let fingerprintMemo: Promise<string> | undefined;

/** Bumps when tests drop the local database, so process caches cannot skip a write. */
export function localDbEpoch(): number {
  return dbEpoch;
}

/** Test hook: record every statement passed to sql(). */
export function captureSqlForTests(on: boolean): void {
  captureSql = on;
  if (on) capturedSql.length = 0;
}

export function capturedSqlTexts(): readonly string[] {
  return capturedSql;
}

/** `skip` once a cold isolate has already applied this exact inline DDL list. */
export function inlineSchemaDecision(stored: string | null, current: string): 'apply' | 'skip' {
  return stored !== null && stored.length > 0 && stored === current ? 'skip' : 'apply';
}

export function inlineSchemaStatementCount(): number {
  return INLINE_SCHEMA_STATEMENTS.length;
}

export function inlineSchemaFingerprint(): Promise<string> {
  fingerprintMemo ??= sha256Hex(INLINE_SCHEMA_STATEMENTS.join('\n'));
  return fingerprintMemo;
}

export class DatabaseUnavailableError extends Error {
  readonly code = 'database_unavailable' as const;
  constructor(message = 'database_unavailable') {
    super(message);
    this.name = 'DatabaseUnavailableError';
  }
}

export function dbMode(): 'postgres' | 'pglite' | 'none' {
  if (databaseUrl !== '') return 'postgres';
  if (localSql) return 'pglite';
  return 'none';
}

/** Used by src/lib/dbPglite.ts — do not call from API routes. */
export function registerLocalSql(fn: SqlFn): void {
  localSql = fn;
}

export function isDatabaseUnavailable(error: unknown): boolean {
  return error instanceof DatabaseUnavailableError;
}

export function isUndefinedTable(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: string }).code;
  if (code === '42P01') return true;
  const msg = String((error as { message?: string }).message ?? error).toLowerCase();
  return msg.includes('does not exist') && msg.includes('relation');
}

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  if (captureSql) capturedSql.push(text);
  if (databaseUrl !== '') {
    const c = await getClient();
    await ensurePostgresSchema(c);
    const rows = await c.unsafe(text, params as never[]);
    return rows as unknown as T[];
  }
  if (localSql) {
    return localSql<T>(text, params);
  }
  if (hosted) {
    throw new DatabaseUnavailableError(
      'DATABASE_URL is not set on the hosted app; cloud auth/saves need Postgres',
    );
  }
  throw new DatabaseUnavailableError(
    'No database: set DATABASE_URL or load src/lib/dbPglite.ts for local PGlite',
  );
}

async function getClient(): Promise<ReturnType<typeof postgres>> {
  if (client) return client;
  const { default: postgresFn } = await import('postgres');
  client = postgresFn(databaseUrl, {
    max: 5,
    // Transaction poolers (common on serverless) reject prepared statements.
    prepare: false,
    idle_timeout: 20,
    connect_timeout: 30,
  });
  return client;
}

/**
 * Idempotent DDL safety net when build-time migrate.mjs did not run
 * (common on hosted publish if DATABASE_URL was unset during `npm run build`).
 * Keeps migrations in sync, including guest credentials from 009.
 *
 * A cold isolate used to run every statement below. It now reads
 * app_schema_guard and skips the list when the stored hash still matches.
 * Any edit to INLINE_SCHEMA_STATEMENTS changes the hash, so the next cold
 * start applies the idempotent list once and stores the new hash.
 */
async function ensurePostgresSchema(c: ReturnType<typeof postgres>): Promise<void> {
  if (schemaReady) return schemaReady;
  schemaReady = (async () => {
    const current = await inlineSchemaFingerprint();
    const stored = await readSchemaFingerprint(c);
    if (inlineSchemaDecision(stored, current) === 'skip') return;
    for (const statement of INLINE_SCHEMA_STATEMENTS) {
      await c.unsafe(statement);
    }
    await c.unsafe(
      `insert into app_schema_guard (id, fingerprint, checked_at)
       values (1, $1, now())
       on conflict (id) do update set
         fingerprint = excluded.fingerprint,
         checked_at = now()`,
      [current],
    );
  })().catch((error: unknown) => {
    schemaReady = undefined;
    throw error;
  });
  return schemaReady;
}

async function readSchemaFingerprint(
  c: ReturnType<typeof postgres>,
): Promise<string | null> {
  try {
    const rows = await c.unsafe<{ fingerprint?: unknown }[]>(
      `select fingerprint from app_schema_guard where id = 1`,
    );
    const fingerprint = rows[0]?.fingerprint;
    return typeof fingerprint === 'string' ? fingerprint : null;
  } catch (error) {
    if (isUndefinedTable(error)) return null;
    throw error;
  }
}

/** Mirrors migrations/001 – 011 as individual statements (postgres.js-safe). */
const INLINE_SCHEMA_STATEMENTS = [
  `create table if not exists saves (
    owner_key text primary key,
    payload text not null,
    schema_version integer not null default 3,
    updated_at timestamptz not null default now()
  )`,
  `create index if not exists saves_updated_at_idx on saves (updated_at desc)`,
  `create table if not exists season_stats (
    id bigserial primary key,
    season_id integer not null,
    owner_key text not null,
    clan_code text,
    clan_name text,
    wins integer not null default 0,
    losses integer not null default 0,
    tokens integer not null default 0,
    members integer not null default 0,
    updated_at timestamptz not null default now()
  )`,
  `create unique index if not exists season_stats_season_owner_uidx
    on season_stats (season_id, owner_key)`,
  `create table if not exists clan_results (
    id bigserial primary key,
    season_id integer not null,
    clan_code text not null,
    clan_name text,
    wins integer not null default 0,
    losses integer not null default 0,
    tokens integer not null default 0,
    members integer not null default 0,
    updated_at timestamptz not null default now()
  )`,
  `create unique index if not exists clan_results_season_clan_uidx
    on clan_results (season_id, clan_code)`,
  // DG-120: widen tables created by older migrate runs / prior INLINE creates.
  `alter table season_stats add column if not exists tokens integer not null default 0`,
  `alter table season_stats add column if not exists members integer not null default 0`,
  `alter table season_stats add column if not exists clan_name text`,
  `alter table clan_results add column if not exists tokens integer not null default 0`,
  `alter table clan_results add column if not exists members integer not null default 0`,
  `alter table clan_results add column if not exists clan_name text`,
  // Human seats on the season board (roster size stays in members).
  `alter table season_stats add column if not exists humans integer not null default 0`,
  `alter table clan_results add column if not exists humans integer not null default 0`,
  `create index if not exists clan_results_season_score_idx
    on clan_results (season_id, wins desc, tokens desc)`,
  `create table if not exists users (
    id text primary key,
    username text not null,
    password_hash text not null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  )`,
  `create unique index if not exists users_username_lower_uidx
    on users (lower(username))`,
  `create table if not exists sessions (
    token_hash text primary key,
    user_id text not null references users (id) on delete cascade,
    expires_at timestamptz not null,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists sessions_user_id_idx on sessions (user_id)`,
  `create index if not exists sessions_expires_at_idx on sessions (expires_at)`,
  `create table if not exists rate_limits (
    key text primary key,
    count integer not null default 0,
    reset_at timestamptz not null
  )`,
  `create index if not exists rate_limits_reset_at_idx on rate_limits (reset_at)`,
  `create table if not exists clan_halls (
    code text primary key,
    clan_id text not null,
    name text not null,
    payload text not null,
    updated_at timestamptz not null default now(),
    created_at timestamptz not null default now()
  )`,
  `create index if not exists clan_halls_updated_at_idx on clan_halls (updated_at desc)`,
  `create unique index if not exists clan_halls_clan_id_uidx on clan_halls (clan_id)`,
  `create table if not exists clan_hall_seats (
    user_id text primary key,
    clan_code text not null references clan_halls (code) on delete cascade,
    member_id text not null,
    updated_at timestamptz not null default now()
  )`,
  `create index if not exists clan_hall_seats_clan_code_idx on clan_hall_seats (clan_code)`,
  // DG-122: live 4v4 matchmaking queue + matches.
  `create table if not exists match_queue (
    id text primary key,
    user_id text not null,
    clan_code text not null,
    clan_name text not null,
    team_cp integer not null,
    avg_cp integer not null,
    bracket text not null,
    challenge_up boolean not null default false,
    at_top boolean not null default false,
    roster_json text not null,
    season_id integer not null default 1,
    created_at timestamptz not null default now()
  )`,
  `create unique index if not exists match_queue_user_uidx on match_queue (user_id)`,
  `create index if not exists match_queue_bracket_created_idx
    on match_queue (bracket, created_at)`,
  `create table if not exists matches (
    id text primary key,
    seed integer not null,
    bracket text not null,
    band_label text not null,
    team_a_user_id text not null,
    team_b_user_id text not null,
    team_a_clan_code text not null,
    team_b_clan_code text not null,
    team_a_clan_name text not null,
    team_b_clan_name text not null,
    team_a_roster text not null,
    team_b_roster text not null,
    team_a_team_cp integer not null,
    team_b_team_cp integer not null,
    status text not null default 'ready',
    created_at timestamptz not null default now()
  )`,
  `create index if not exists matches_team_a_user_idx on matches (team_a_user_id, created_at desc)`,
  `create index if not exists matches_team_b_user_idx on matches (team_b_user_id, created_at desc)`,
  `create index if not exists matches_status_created_idx on matches (status, created_at desc)`,
  `create table if not exists match_reports (
    match_id text not null references matches (id) on delete cascade,
    user_id text not null,
    won boolean not null,
    season_id integer not null default 1,
    clan_code text,
    clan_name text,
    tokens integer not null default 0,
    members integer not null default 0,
    humans integer not null default 0,
    created_at timestamptz not null default now(),
    primary key (match_id, user_id)
  )`,
  `alter table match_reports add column if not exists humans integer not null default 0`,
  `create index if not exists match_reports_season_idx on match_reports (season_id, created_at desc)`,
  `create table if not exists season_clock (
    id integer primary key,
    epoch_ms bigint not null,
    length_ms bigint not null,
    season_id integer not null,
    started_at bigint not null,
    ends_at bigint not null,
    updated_at timestamptz not null default now()
  )`,
  `create table if not exists guest_credentials (
    owner_key text primary key,
    secret_hash text not null,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists guest_credentials_created_at_idx
    on guest_credentials (created_at)`,
  // 010: board sort, guest-save count, ready-match lookup. Keep the score
  // expression identical to listClanResults (humans * 40 = CLAN_SCORE_PER_HUMAN).
  `create index if not exists clan_results_season_board_idx
    on clan_results (
      season_id,
      (wins * 100 + tokens + members * 8 + humans * 40 - losses * 12) desc,
      clan_name asc nulls last,
      clan_code asc
    )`,
  `create index if not exists saves_guest_ac_idx
    on saves (owner_key)
    where owner_key like 'ac:%'`,
  `create index if not exists matches_ready_team_a_created_idx
    on matches (team_a_user_id, created_at desc)
    where status = 'ready'`,
  `create index if not exists matches_ready_team_b_created_idx
    on matches (team_b_user_id, created_at desc)
    where status = 'ready'`,
  `create table if not exists app_schema_guard (
    id integer primary key,
    fingerprint text not null,
    checked_at timestamptz not null default now()
  )`,
  `create table if not exists save_counters (
    key text primary key,
    n bigint not null
  )`,
  `create or replace function saves_guest_count_trg()
    returns trigger
    language plpgsql
    as $$
    begin
      if tg_op = 'INSERT' then
        if new.owner_key like 'ac:%' then
          update save_counters set n = n + 1 where key = 'guest_ac';
        end if;
        return new;
      elsif tg_op = 'DELETE' then
        if old.owner_key like 'ac:%' then
          update save_counters set n = n - 1 where key = 'guest_ac';
        end if;
        return old;
      elsif tg_op = 'UPDATE' then
        if (old.owner_key like 'ac:%') is distinct from (new.owner_key like 'ac:%') then
          if new.owner_key like 'ac:%' then
            update save_counters set n = n + 1 where key = 'guest_ac';
          else
            update save_counters set n = n - 1 where key = 'guest_ac';
          end if;
        end if;
        return new;
      end if;
      return null;
    end;
    $$`,
  `drop trigger if exists saves_guest_count on saves`,
  `create trigger saves_guest_count
    after insert or update or delete on saves
    for each row execute function saves_guest_count_trg()`,
  `do $$
    begin
      lock table saves in share row exclusive mode;
      insert into save_counters (key, n)
      select 'guest_ac', count(*)::bigint
      from saves
      where owner_key like 'ac:%'
      on conflict (key) do update set n = excluded.n;
    end;
    $$`,
  // 011: Dungeon Raid Duel
  `create table if not exists raid_duel_queue (
    user_id text primary key,
    ticket_id text not null,
    display_name text not null,
    clan_code text not null default '',
    cp integer not null,
    kit_json text not null,
    created_at timestamptz not null default now()
  )`,
  `create index if not exists raid_duel_queue_created_idx
    on raid_duel_queue (created_at)`,
  `create table if not exists raid_duel_matches (
    id text primary key,
    seed integer not null,
    status text not null default 'pending_accept',
    band_label text not null default '',
    user_a text not null,
    user_b text not null,
    name_a text not null,
    name_b text not null,
    clan_a text not null default '',
    clan_b text not null default '',
    cp_a integer not null,
    cp_b integer not null,
    kit_a text not null,
    kit_b text not null,
    escrow_a integer not null default 0,
    escrow_b integer not null default 0,
    same_clan boolean not null default false,
    winner_user_id text,
    a_score integer,
    b_score integer,
    system_gold integer not null default 0,
    burn_gold integer not null default 0,
    payout_mul real not null default 1,
    result_json text,
    accepted_a boolean not null default false,
    accepted_b boolean not null default false,
    phase_a_done boolean not null default false,
    phase_b_done boolean not null default false,
    forfeit_user_id text,
    created_at timestamptz not null default now(),
    accepted_at timestamptz,
    settled_at timestamptz
  )`,
  `create index if not exists raid_duel_matches_user_a_idx
    on raid_duel_matches (user_a, created_at desc)`,
  `create index if not exists raid_duel_matches_user_b_idx
    on raid_duel_matches (user_b, created_at desc)`,
  `create index if not exists raid_duel_matches_status_idx
    on raid_duel_matches (status, created_at desc)`,
  `create table if not exists raid_duel_reports (
    match_id text not null references raid_duel_matches (id) on delete cascade,
    user_id text not null,
    phase text not null,
    created_at timestamptz not null default now(),
    primary key (match_id, user_id, phase)
  )`,
  `create table if not exists raid_duel_ledger (
    id text primary key,
    match_id text,
    user_id text not null,
    kind text not null,
    amount integer not null,
    gold_before integer not null,
    gold_after integer not null,
    meta text,
    created_at timestamptz not null default now()
  )`,
  `create unique index if not exists raid_duel_ledger_idem_uidx
    on raid_duel_ledger (match_id, user_id, kind)
    where match_id is not null`,
  `create index if not exists raid_duel_ledger_user_idx
    on raid_duel_ledger (user_id, created_at desc)`,
  `create table if not exists raid_duel_pair_history (
    user_lo text not null,
    user_hi text not null,
    fight_count integer not null default 0,
    window_started_at timestamptz not null default now(),
    last_match_id text,
    updated_at timestamptz not null default now(),
    primary key (user_lo, user_hi)
  )`,
  `create table if not exists raid_duel_wallet (
    owner_key text primary key,
    gold_seq integer not null default 0,
    matches_today integer not null default 0,
    system_gold_today integer not null default 0,
    shop_chests_today integer not null default 0,
    day_key text not null default '',
    pending_gold_ack boolean not null default false,
    updated_at timestamptz not null default now()
  )`,
  `alter table raid_duel_wallet
    add column if not exists pending_gold_ack boolean not null default false`,
  `alter table raid_duel_matches
    add column if not exists settling_at timestamptz`,
];

/**
 * Run `fn` inside a DB transaction (Postgres begin / PGlite BEGIN–COMMIT).
 * Nested sql() calls outside `q` are not part of the transaction.
 */
export async function withTransaction<T>(fn: (q: SqlFn) => Promise<T>): Promise<T> {
  if (databaseUrl !== '') {
    const c = await getClient();
    await ensurePostgresSchema(c);
    // postgres.js transaction API.
    return await (c as unknown as {
      begin: <R>(cb: (tx: { unsafe: (t: string, p?: never[]) => Promise<unknown> }) => Promise<R>) => Promise<R>;
    }).begin(async (tx) => {
      const q: SqlFn = async <R = Record<string, unknown>>(text: string, params: unknown[] = []) => {
        if (captureSql) capturedSql.push(text);
        const rows = await tx.unsafe(text, params as never[]);
        return rows as unknown as R[];
      };
      return fn(q);
    });
  }
  if (localSql) {
    await localSql('begin');
    try {
      const result = await fn(localSql);
      await localSql('commit');
      return result;
    } catch (error) {
      try {
        await localSql('rollback');
      } catch {
        /* ignore */
      }
      throw error;
    }
  }
  throw new DatabaseUnavailableError(
    'No database: set DATABASE_URL or load src/lib/dbPglite.ts for local PGlite',
  );
}

/** Test helper: drop cached client / local registration so the next sql() rebuilds. */
export function resetLocalDbForTests(): void {
  if (client) {
    void client.end({ timeout: 1 }).catch(() => undefined);
  }
  client = undefined;
  schemaReady = undefined;
  localSql = undefined;
  dbEpoch += 1;
}
