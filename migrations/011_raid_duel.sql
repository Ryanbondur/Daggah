-- Dungeon Raid Duel: live 1v1 queue, matches, escrow ledger, rematch history.
-- Additive / IF NOT EXISTS — safe on live DB. Existing players unaffected until Act 9 unlock.

create table if not exists raid_duel_queue (
  user_id text primary key,
  ticket_id text not null,
  display_name text not null,
  clan_code text not null default '',
  cp integer not null,
  kit_json text not null,
  created_at timestamptz not null default now()
);

create index if not exists raid_duel_queue_created_idx
  on raid_duel_queue (created_at);

create table if not exists raid_duel_matches (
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
);

create index if not exists raid_duel_matches_user_a_idx
  on raid_duel_matches (user_a, created_at desc);
create index if not exists raid_duel_matches_user_b_idx
  on raid_duel_matches (user_b, created_at desc);
create index if not exists raid_duel_matches_status_idx
  on raid_duel_matches (status, created_at desc);

create table if not exists raid_duel_reports (
  match_id text not null references raid_duel_matches (id) on delete cascade,
  user_id text not null,
  phase text not null,
  created_at timestamptz not null default now(),
  primary key (match_id, user_id, phase)
);

create table if not exists raid_duel_ledger (
  id text primary key,
  match_id text,
  user_id text not null,
  kind text not null,
  amount integer not null,
  gold_before integer not null,
  gold_after integer not null,
  meta text,
  created_at timestamptz not null default now()
);

create unique index if not exists raid_duel_ledger_idem_uidx
  on raid_duel_ledger (match_id, user_id, kind)
  where match_id is not null;
create index if not exists raid_duel_ledger_user_idx
  on raid_duel_ledger (user_id, created_at desc);

create table if not exists raid_duel_pair_history (
  user_lo text not null,
  user_hi text not null,
  fight_count integer not null default 0,
  window_started_at timestamptz not null default now(),
  last_match_id text,
  updated_at timestamptz not null default now(),
  primary key (user_lo, user_hi)
);

-- Server-authoritative gold sequence + day caps (clients cannot forge via save PUT).
create table if not exists raid_duel_wallet (
  owner_key text primary key,
  gold_seq integer not null default 0,
  matches_today integer not null default 0,
  system_gold_today integer not null default 0,
  shop_chests_today integer not null default 0,
  day_key text not null default '',
  pending_gold_ack boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table raid_duel_wallet
  add column if not exists pending_gold_ack boolean not null default false;

-- Stuck-settle reclaim clock (crash-safe claimSettle).
alter table raid_duel_matches
  add column if not exists settling_at timestamptz;
