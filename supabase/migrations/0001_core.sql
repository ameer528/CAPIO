create extension if not exists pgcrypto;

create table if not exists assets (
  id uuid primary key default gen_random_uuid(),
  ticker text not null, name text not null, issuer text not null,
  network text not null default 'solana', mint text not null,
  token_program text, decimals int, registered_multiplier numeric,
  verification_status text not null default 'unverified' check (verification_status in ('unverified','verified','unknown')),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (network, mint)
);

create table if not exists observations (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references assets(id) on delete cascade,
  provider text not null, kind text not null check (kind in ('price','multiplier','mint','liquidity','issuer')),
  value_num numeric, value_text text, unit text,
  observed_at timestamptz not null, retrieved_at timestamptz not null default now(),
  raw jsonb, is_historical boolean not null default false
);
create index if not exists obs_asset_kind on observations(asset_id, kind, observed_at desc);

create table if not exists policies (
  id text not null, version int not null, operation text not null,
  definition jsonb not null, created_at timestamptz not null default now(),
  primary key (id, version)
);

create table if not exists verifications (
  id uuid primary key default gen_random_uuid(),
  asset_id uuid not null references assets(id),
  operation text not null, decision text not null check (decision in ('PASS','CAUTION','BLOCK','INSUFFICIENT_EVIDENCE')),
  policy_id text not null, policy_version int not null,
  checks jsonb not null, reasons jsonb not null,
  created_at timestamptz not null default now(),
  foreign key (policy_id, policy_version) references policies(id, version)
);

create table if not exists receipts (
  id uuid primary key default gen_random_uuid(),
  verification_id uuid not null references verifications(id),
  supersedes uuid references receipts(id),
  schema_version text not null, canonical_json text not null,
  hash text not null, hash_algorithm text not null default 'SHA-256',
  created_at timestamptz not null default now()
);

create table if not exists provider_health (
  provider text primary key, status text not null check (status in ('available','degraded','unavailable')),
  last_checked timestamptz not null default now(), detail text
);

create or replace function capio_block_mutation() returns trigger language plpgsql as $$
begin raise exception 'CAPIO: % is immutable', tg_table_name; end $$;
drop trigger if exists receipts_immutable on receipts;
create trigger receipts_immutable before update or delete on receipts for each row execute function capio_block_mutation();
drop trigger if exists verifications_immutable on verifications;
create trigger verifications_immutable before update or delete on verifications for each row execute function capio_block_mutation();

alter table assets enable row level security;
alter table observations enable row level security;
alter table policies enable row level security;
alter table verifications enable row level security;
alter table receipts enable row level security;
alter table provider_health enable row level security;
do $$ declare t text; begin
  foreach t in array array['assets','observations','policies','verifications','receipts','provider_health'] loop
    execute format('drop policy if exists public_read on %I', t);
    execute format('create policy public_read on %I for select using (true)', t);
  end loop; end $$;
