-- Server-issued guest sync secrets. The account code stays the save key;
-- the secret hash is what the server checks. Legacy rows with a save and no
-- credential here keep working until the player creates a new code.
create table if not exists guest_credentials (
  owner_key text primary key,
  secret_hash text not null,
  created_at timestamptz not null default now()
);

create index if not exists guest_credentials_created_at_idx
  on guest_credentials (created_at);
