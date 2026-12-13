-- Read-path indexes for the clan board, guest-save ceiling, and ready-match lookup.
-- Idempotent. Safe on a database that already has saves, clan_results, and matches.
--
-- CREATE INDEX CONCURRENTLY is intentionally not used. scripts/migrate.mjs runs
-- each file inside a transaction, and Postgres rejects CONCURRENTLY there. These
-- indexes cover thousands of rows, so a normal CREATE INDEX holds a brief
-- ShareLock (writes wait, reads do not). IF NOT EXISTS makes a re-run a no-op.
--
-- clan_results_season_board_idx matches listClanResults exactly:
--   order by (wins * 100 + tokens + members * 8 + humans * 40 - losses * 12) desc,
--            clan_name asc nulls last,
--            clan_code asc
-- 40 is CLAN_SCORE_PER_HUMAN in api/_lib/clanBoard.ts. The SQL sort is not
-- clamped at zero; the API clamps after the rows are fetched. Keep this
-- expression identical to that ORDER BY.
--
-- saves_guest_ac_idx matches `owner_key like 'ac:%'`. A count of that set still
-- seq-scans when most saves are guests (the index is most of the table), so
-- the API reads save_counters.guest_ac, maintained by a row trigger.
--
-- matches_ready_team_*_idx serve the ready-match poll as two index scans
-- combined with UNION ALL. The previous OR could not use one user index.

create index if not exists clan_results_season_board_idx
  on clan_results (
    season_id,
    (wins * 100 + tokens + members * 8 + humans * 40 - losses * 12) desc,
    clan_name asc nulls last,
    clan_code asc
  );

create index if not exists saves_guest_ac_idx
  on saves (owner_key)
  where owner_key like 'ac:%';

create index if not exists matches_ready_team_a_created_idx
  on matches (team_a_user_id, created_at desc)
  where status = 'ready';

create index if not exists matches_ready_team_b_created_idx
  on matches (team_b_user_id, created_at desc)
  where status = 'ready';

-- Cold-isolate guard. The API stores a hash of its inline DDL here and skips
-- that list when the hash still matches. The row is filled on first use.
create table if not exists app_schema_guard (
  id integer primary key,
  fingerprint text not null,
  checked_at timestamptz not null default now()
);

create table if not exists save_counters (
  key text primary key,
  n bigint not null
);

create or replace function saves_guest_count_trg()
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
$$;

drop trigger if exists saves_guest_count on saves;
create trigger saves_guest_count
  after insert or update or delete on saves
  for each row execute function saves_guest_count_trg();

-- Recount while writers are blocked so a replay matches the table and does
-- not race the trigger.
do $$
begin
  lock table saves in share row exclusive mode;
  insert into save_counters (key, n)
  select 'guest_ac', count(*)::bigint
  from saves
  where owner_key like 'ac:%'
  on conflict (key) do update set n = excluded.n;
end;
$$;
