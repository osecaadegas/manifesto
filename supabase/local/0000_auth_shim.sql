-- =====================================================================
-- LOCAL DEVELOPMENT / TEST SHIM ONLY - never applied to Supabase.
-- Recreates the small part of Supabase's `auth` schema the platform
-- depends on, so migrations and RLS policies can run unchanged against
-- a plain PostgreSQL / PGlite instance.
-- =====================================================================

create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  encrypted_password text,
  email_confirmed_at timestamptz,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Mirrors Supabase's auth.uid(): reads the identity of the current request.
-- Locally the identity is injected with `set local app.user_id = '<uuid>'`.
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('app.user_id', true), '')::uuid;
$$;

create or replace function auth.role()
returns text
language sql
stable
as $$
  select coalesce(nullif(current_setting('app.user_role', true), ''), 'authenticated');
$$;
