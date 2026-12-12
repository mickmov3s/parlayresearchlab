-- Parlay Research Lab — Phase 2 Supabase schema (v18 scaffold)
-- Run this whole file once in Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Safe to re-run: tables/indexes use IF NOT EXISTS, policies are dropped
-- and recreated. RLS is ON for every table. The site only ever uses the
-- anon (public) key + the signed-in user's JWT; Row Level Security is what
-- keeps each user's rows private. NEVER put the service_role key in the
-- site or this repo — it bypasses RLS completely.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.profiles is 'One row per signed-in user. Owner-only via RLS.';

-- ----------------------------------------------------------------- tickets
-- client_id is the ticket id generated on the device (merge key for sync).
create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, client_id)
);
comment on table public.tickets is 'Synced Ticket Log rows; data is the full ticket JSON from the device. Last-write-wins by updated_at.';
create index if not exists tickets_user_updated_idx on public.tickets (user_id, updated_at desc);

-- --------------------------------------------------------- bankroll settings
create table if not exists public.bankroll_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  bankroll numeric not null default 100 check (bankroll >= 0),
  loss_limit numeric not null default 20 check (loss_limit >= 0),
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
comment on table public.bankroll_settings is 'Bankroll, daily loss limit, and UI settings (Simple Mode, dollars/units, stake). One row per user.';

-- --------------------------------------------------------------- tail picks
create table if not exists public.tail_picks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null,
  data jsonb not null default '{}'::jsonb,
  is_public boolean not null default false,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, client_id)
);
comment on table public.tail_picks is 'User-posted picks for friends to tail. Public read ONLY where is_public = true; writes owner-only.';
create index if not exists tail_picks_public_idx on public.tail_picks (is_public, updated_at desc);

-- --------------------------------------------------------- push subscriptions
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  endpoint text not null,
  subscription jsonb not null,
  created_at timestamptz not null default now(),
  unique (user_id, endpoint)
);
comment on table public.push_subscriptions is 'Web Push subscriptions per device. Owner-only; sending needs a server with the VAPID private key (never in the site).';

-- --------------------------------------------------------------------- RLS
alter table public.profiles enable row level security;
alter table public.tickets enable row level security;
alter table public.bankroll_settings enable row level security;
alter table public.tail_picks enable row level security;
alter table public.push_subscriptions enable row level security;

-- profiles: owner only
drop policy if exists profiles_owner on public.profiles;
create policy profiles_owner on public.profiles
  for all using (auth.uid() = id) with check (auth.uid() = id);

-- tickets: owner only
drop policy if exists tickets_owner on public.tickets;
create policy tickets_owner on public.tickets
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- bankroll_settings: owner only
drop policy if exists bankroll_settings_owner on public.bankroll_settings;
create policy bankroll_settings_owner on public.bankroll_settings
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- tail_picks: owner writes; anyone (incl. signed-out) reads public rows only
drop policy if exists tail_picks_owner on public.tail_picks;
create policy tail_picks_owner on public.tail_picks
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists tail_picks_public_read on public.tail_picks;
create policy tail_picks_public_read on public.tail_picks
  for select using (is_public = true);

-- push_subscriptions: owner only
drop policy if exists push_subscriptions_owner on public.push_subscriptions;
create policy push_subscriptions_owner on public.push_subscriptions
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ------------------------------------------------------------------ grants
-- New Supabase projects do not auto-expose SQL-created tables to the Data
-- API: without these grants PostgREST returns PGRST205 (table not in schema
-- cache). RLS above still decides which rows each role can touch.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.profiles to anon, authenticated;
grant select, insert, update, delete on public.tickets to anon, authenticated;
grant select, insert, update, delete on public.bankroll_settings to anon, authenticated;
grant select, insert, update, delete on public.tail_picks to anon, authenticated;
grant select on public.tail_picks to anon;
grant select, insert, update, delete on public.push_subscriptions to anon, authenticated;
notify pgrst, 'reload schema';
