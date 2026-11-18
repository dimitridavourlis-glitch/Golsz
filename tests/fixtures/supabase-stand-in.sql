-- ============================================================
-- Stand-ins for what a Supabase project provides before supabase-schema.sql
-- runs. tests/_pg.cjs loads this into an in-memory Postgres (PGlite), then
-- applies supabase-schema.sql on top, so the schema's real policies,
-- triggers and functions run in tests with no network and no secrets.
--
-- Two kinds of object live here:
--   1. Supabase's own plumbing (roles, default grants, auth.*, storage.*,
--      net.http_post). Written to behave like Supabase's: PostgREST sets the
--      role with SET LOCAL ROLE and the token with
--      set_config('request.jwt.claims', <json>, true), and auth.uid(),
--      auth.role() and auth.jwt() read that setting.
--   2. The GOLSZ base tables and policies that predate the migration
--      history (supabase-schema.sql's header: "assumes the base tables
--      already exist"). Columns are the ones that header and migration 004
--      document. Every base POLICY and base FUNCTION below is marked
--      ASSUMED, NOT INTROSPECTED: it is written from CLAUDE.md's description,
--      not read from the live database. Until the read-only live probe
--      (job 250, t6) confirms them, a test that passes because of one of
--      them proves the assumption, not production.
-- ============================================================

-- ---------- Roles (Supabase's API roles) ----------
-- service_role bypasses RLS on Supabase; anon and authenticated do not.
create role anon nologin noinherit;
create role authenticated nologin noinherit;
create role service_role nologin noinherit bypassrls;

-- ---------- Supabase's default grants ----------
-- Supabase grants the API roles every table, function and sequence in
-- public by default; row level security (and explicit revokes in
-- supabase-schema.sql) is what narrows them. Set before anything is created
-- so every object below and in supabase-schema.sql gets them.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;

-- Supabase preinstalls pgcrypto in the extensions schema and puts that
-- schema on the search path (migration 078's token default calls
-- gen_random_bytes()).
create schema if not exists extensions;
grant usage on schema extensions to anon, authenticated, service_role;
create extension if not exists pgcrypto with schema extensions;
set search_path to "$user", public, extensions;

-- ---------- auth ----------
create schema auth;
grant usage on schema auth to anon, authenticated, service_role;

-- Only the columns supabase-schema.sql reads (id, email,
-- raw_user_meta_data, raw_app_meta_data), plus created_at.
-- raw_app_meta_data is writable only through the Admin API (service role);
-- 158.2's handle_new_user() reads managed_by_parent from it.
create table auth.users (
  id                 uuid primary key default gen_random_uuid(),
  email              text unique,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  raw_app_meta_data  jsonb not null default '{}'::jsonb,
  created_at         timestamptz not null default now()
);

-- Supabase's definitions: the older per-claim setting if present, else the
-- request.jwt.claims JSON that PostgREST sets on every request.
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')
  )::jsonb
$$;

create function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

create function auth.role() returns text language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role')
  )::text
$$;

grant execute on function auth.jwt(), auth.uid(), auth.role() to anon, authenticated, service_role;

-- ---------- storage (minimal) ----------
create schema storage;
grant usage on schema storage to anon, authenticated, service_role;

create table storage.buckets (
  id                 text primary key,
  name               text not null,
  public             boolean default false,
  file_size_limit    bigint,
  allowed_mime_types text[],
  created_at         timestamptz default now(),
  updated_at         timestamptz default now()
);

create table storage.objects (
  id         uuid primary key default gen_random_uuid(),
  bucket_id  text references storage.buckets(id),
  name       text,
  owner      uuid,
  metadata   jsonb,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table storage.buckets enable row level security;
alter table storage.objects enable row level security;
grant all on storage.buckets, storage.objects to anon, authenticated, service_role;

-- Supabase's definition: every path segment but the file name.
create function storage.foldername(name text) returns text[] language plpgsql as $$
declare _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[1:array_length(_parts, 1) - 1];
end
$$;
grant execute on function storage.foldername(text) to anon, authenticated, service_role;

-- ---------- pg_net (no-op) ----------
-- PGlite has no pg_net. notify_send_push() (migration 026) calls
-- net.http_post() from a trigger; here it sends nothing and returns a fake
-- request id, so inserts into messages/follows behave as they do live.
create schema net;
grant usage on schema net to anon, authenticated, service_role;
create function net.http_post(
  url text,
  body jsonb default '{}'::jsonb,
  params jsonb default '{}'::jsonb,
  headers jsonb default '{"Content-Type": "application/json"}'::jsonb,
  timeout_milliseconds integer default 5000
) returns bigint language sql as $$ select 0::bigint $$;
grant execute on function net.http_post(text, jsonb, jsonb, jsonb, integer) to anon, authenticated, service_role;

-- ---------- Realtime ----------
create publication supabase_realtime;

-- ============================================================
-- GOLSZ base tables (supabase-schema.sql header + migration 004's
-- "confirmed real shape"; later columns are added by the migrations).
-- Column TYPES not given there are ASSUMED (noted per column).
-- ============================================================

-- plan_tier: confirmed live as 'starter' | 'pro' | 'elite' before 048 added
-- 'free'. profiles.role is an enum whose values were never confirmed, so it
-- is text here rather than an invented enum.
create type plan_tier as enum ('starter', 'pro', 'elite');

-- ASSUMED: profiles.id references auth.users with on delete cascade
-- (CLAUDE.md: deleting the auth.users row "cascades to profiles"); the
-- plan default 'starter' is ASSUMED.
create table profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  full_name  text,
  role       text,
  plan       plan_tier not null default 'starter',
  dob        date,
  created_at timestamptz not null default now()
);

create table clubs (
  id         uuid primary key default gen_random_uuid(),
  name       text,
  city       text,
  country    text,
  created_at timestamptz not null default now()
);

-- ASSUMED: athletes/coaches/agents/parent_links/scout_history reference
-- profiles WITHOUT on delete cascade (CLAUDE.md: they "don't cascade from
-- profiles", which is why admin_delete_profile_data() cleans them up).
-- ASSUMED types: height_cm, grad_year integer; weight_kg, gpa numeric.
create table athletes (
  id         uuid primary key references profiles(id),
  sport      text,
  position   text,
  height_cm  integer,
  weight_kg  numeric,
  grad_year  integer,
  gpa        numeric,
  club_id    uuid references clubs(id),
  highlights jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table coaches (
  id      uuid primary key references profiles(id),
  club_id uuid references clubs(id),
  title   text
);

create table agents (
  id     uuid primary key references profiles(id),
  agency text
);

-- Migration 004 adds id/relationship/approved_at/created_at.
create table parent_links (
  parent_id  uuid not null references profiles(id),
  athlete_id uuid not null references profiles(id)
);

-- Migration 010 adds conversation_id.
create table scout_history (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id),
  messages   jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

alter table profiles      enable row level security;
alter table clubs         enable row level security;
alter table athletes      enable row level security;
alter table coaches       enable row level security;
alter table agents        enable row level security;
alter table parent_links  enable row level security;
alter table scout_history enable row level security;

-- ASSUMED, NOT INTROSPECTED: the pre-004 is_parent_of(), which migration
-- 004 says "granted access on ANY parent_links row, with no approval gate".
-- supabase-schema.sql replaces it (004) with the approved-only version.
create function is_parent_of(child uuid)
returns boolean language sql security definer set search_path to 'public' as $$
  select exists (select 1 from parent_links where parent_id = auth.uid() and athlete_id = child);
$$;

-- ASSUMED, NOT INTROSPECTED: profiles_self, quoted in supabase-schema.sql
-- as "(id = auth.uid()) OR is_parent_of(id)", for every
-- command (CLAUDE.md: "a broad self-row UPDATE").
create policy profiles_self on profiles for all
  using (id = auth.uid() or is_parent_of(id))
  with check (id = auth.uid() or is_parent_of(id));

-- ASSUMED, NOT INTROSPECTED: athletes_rw, owner or approved parent, every
-- command (CLAUDE.md: "the pre-existing athletes_rw/profiles_self policies").
create policy athletes_rw on athletes for all
  using (id = auth.uid() or is_parent_of(id))
  with check (id = auth.uid() or is_parent_of(id));

-- ASSUMED, NOT INTROSPECTED: scout_history's "existing owner-scoped
-- policies" (migration 010), read and insert, owner or approved parent
-- (CLAUDE.md: "auth.uid() = owner_id OR is_parent_of(owner_id)").
create policy scout_history_read on scout_history for select
  using (user_id = auth.uid() or is_parent_of(user_id));
create policy scout_history_insert on scout_history for insert
  with check (user_id = auth.uid());

-- ASSUMED, NOT INTROSPECTED: each side of a parent link can see it.
-- supabase-schema.sql adds parent_links_approve and parent_links_delete.
create policy parent_links_read on parent_links for select
  using (parent_id = auth.uid() or athlete_id = auth.uid());

-- ASSUMED, NOT INTROSPECTED: clubs is a read-only directory (no write
-- policy). coaches and agents start with RLS on and no policy (fully
-- locked); supabase-schema.sql (027) adds coaches_rw and agents_rw.
create policy clubs_read on clubs for select using (true);

-- ASSUMED, NOT INTROSPECTED: Supabase's usual signup trigger. The schema
-- replaces handle_new_user()'s body several times (004, 005, 008, ...) but
-- never creates the trigger, so the live one predates it.
create function handle_new_user()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  insert into profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();
