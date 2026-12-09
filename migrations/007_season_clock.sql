-- Published snapshot of the global 30-day season window.
-- The formula in src/game/seasonClock.ts is the source of truth; this row
-- records the window the API last served so Postgres and clients match.
-- Mirrored in api/_lib/db.ts INLINE_SCHEMA_STATEMENTS.
create table if not exists season_clock (
  id integer primary key,
  epoch_ms bigint not null,
  length_ms bigint not null,
  season_id integer not null,
  started_at bigint not null,
  ends_at bigint not null,
  updated_at timestamptz not null default now()
);
