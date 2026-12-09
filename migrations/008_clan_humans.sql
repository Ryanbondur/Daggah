-- Human seats on the season board. Roster size stays in members.
-- Mirrored in api/_lib/db.ts INLINE_SCHEMA_STATEMENTS.

alter table season_stats add column if not exists humans integer not null default 0;
alter table clan_results add column if not exists humans integer not null default 0;
alter table match_reports add column if not exists humans integer not null default 0;
