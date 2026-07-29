-- =====================================================================
-- MANIFESTO PLATFORM - 0002 Tenancy
-- Organisations, memberships, departments, teams, locations, settings.
-- This migration also defines the authorisation helper functions that
-- every RLS policy in the platform is built on.
-- =====================================================================

-- ---------------------------------------------------------------------
-- profiles: one row per authenticated identity (1:1 with auth.users)
-- ---------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  technical_id text unique not null,
  display_name text not null,
  headline text,
  avatar_url text,
  locale text not null default 'pt' check (locale in ('pt', 'en')),
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  timezone text not null default 'Europe/Lisbon',
  is_platform_admin boolean not null default false,
  onboarding_completed_at timestamptz,
  terms_accepted_at timestamptz,
  privacy_accepted_at timestamptz,
  cross_org_workload_consent boolean not null default false,
  neutral_profile_mode boolean not null default false,
  deletion_requested_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.profiles is 'Platform-wide user profile. Personal data kept minimal by design (data minimisation).';
comment on column public.profiles.technical_id is 'Stable pseudonymous identifier used by the neutral technical profile.';
comment on column public.profiles.is_platform_admin is 'Super admin flag. Only mutable by service role / SQL migration.';

create trigger profiles_touch before update on public.profiles
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- organisations
-- ---------------------------------------------------------------------
create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text unique not null check (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
  status app.organisation_status not null default 'trial',
  accent_color text not null default '#2563eb' check (accent_color ~* '^#[0-9a-f]{6}$'),
  logo_url text,
  default_locale text not null default 'pt' check (default_locale in ('pt', 'en')),
  timezone text not null default 'Europe/Lisbon',
  suspended_at timestamptz,
  suspended_reason text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger organisations_touch before update on public.organisations
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- organisation_memberships: the tenancy + RBAC join table
-- ---------------------------------------------------------------------
create table public.organisation_memberships (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete cascade,
  invited_email text,
  role app.membership_role not null,
  status app.membership_status not null default 'active',
  job_title text,
  employee_reference text,
  invited_by uuid references public.profiles (id),
  invited_at timestamptz,
  joined_at timestamptz,
  left_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.organisation_memberships
  add constraint memberships_user_or_invite_present
  check (user_id is not null or invited_email is not null);

create unique index memberships_unique_user_role
  on public.organisation_memberships (organisation_id, user_id, role)
  where user_id is not null;

create index memberships_by_user on public.organisation_memberships (user_id) where status = 'active';
create index memberships_by_org on public.organisation_memberships (organisation_id, status);

create trigger memberships_touch before update on public.organisation_memberships
  for each row execute function app.touch_updated_at();

comment on table public.organisation_memberships is
  'A user may hold several roles in several organisations. Role is scoped per organisation, never global (except profiles.is_platform_admin).';

-- ---------------------------------------------------------------------
-- Authorisation helpers.
-- SECURITY DEFINER + a stable search_path so that policies can call them
-- without recursing into the policies of the tables they read.
-- ---------------------------------------------------------------------
create or replace function app.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select coalesce(
    (select p.is_platform_admin from public.profiles p where p.id = app.current_user_id()),
    false
  );
$$;

create or replace function app.is_member(org uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select app.is_platform_admin() or exists (
    select 1
    from public.organisation_memberships m
    where m.organisation_id = org
      and m.user_id = app.current_user_id()
      and m.status = 'active'
  );
$$;

create or replace function app.has_role(org uuid, roles app.membership_role[])
returns boolean
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select app.is_platform_admin() or exists (
    select 1
    from public.organisation_memberships m
    where m.organisation_id = org
      and m.user_id = app.current_user_id()
      and m.status = 'active'
      and m.role = any (roles)
  );
$$;

-- Roles that may administer an organisation.
create or replace function app.is_org_admin(org uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select app.has_role(org, array['org_owner']::app.membership_role[]);
$$;

-- Roles allowed to review/validate work.
create or replace function app.is_reviewer(org uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select app.has_role(org, array['org_owner', 'manager', 'auditor']::app.membership_role[]);
$$;

create or replace function app.is_auditor(org uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select app.has_role(org, array['auditor']::app.membership_role[]);
$$;

-- All organisations the caller can currently see.
create or replace function app.my_organisation_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select m.organisation_id
  from public.organisation_memberships m
  where m.user_id = app.current_user_id()
    and m.status = 'active'
  union
  select o.id from public.organisations o where app.is_platform_admin();
$$;

grant execute on function
  app.is_platform_admin(), app.is_member(uuid), app.has_role(uuid, app.membership_role[]),
  app.is_org_admin(uuid), app.is_reviewer(uuid), app.is_auditor(uuid),
  app.my_organisation_ids(), app.current_user_id()
to authenticated, anon, service_role;

-- ---------------------------------------------------------------------
-- departments / teams / locations
-- ---------------------------------------------------------------------
create table public.departments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null,
  code text,
  description text,
  parent_department_id uuid references public.departments (id) on delete set null,
  archived_at timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, name)
);
create trigger departments_touch before update on public.departments
  for each row execute function app.touch_updated_at();

create table public.locations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null,
  address text,
  timezone text not null default 'Europe/Lisbon',
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, name)
);
create trigger locations_touch before update on public.locations
  for each row execute function app.touch_updated_at();

create table public.teams (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  department_id uuid references public.departments (id) on delete set null,
  location_id uuid references public.locations (id) on delete set null,
  name text not null,
  description text,
  archived_at timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, name)
);
create trigger teams_touch before update on public.teams
  for each row execute function app.touch_updated_at();

create table public.team_members (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  is_lead boolean not null default false,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (team_id, user_id)
);
create index team_members_by_user on public.team_members (user_id) where left_at is null;
create trigger team_members_touch before update on public.team_members
  for each row execute function app.touch_updated_at();

-- Teams a manager leads - used by manager-scoped policies.
create or replace function app.leads_team(team uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select exists (
    select 1 from public.team_members tm
    where tm.team_id = team
      and tm.user_id = app.current_user_id()
      and tm.is_lead
      and tm.left_at is null
  );
$$;
grant execute on function app.leads_team(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- organisation_settings: one row per organisation, holds pilot defaults
-- ---------------------------------------------------------------------
create table public.organisation_settings (
  organisation_id uuid primary key references public.organisations (id) on delete cascade,
  -- Workload thresholds (hours per calendar month). Pilot defaults, editable.
  workload_warning_hours numeric(6, 2) not null default 180 check (workload_warning_hours > 0),
  workload_critical_hours numeric(6, 2) not null default 200 check (workload_critical_hours > 0),
  workload_block_hours numeric(6, 2) not null default 220 check (workload_block_hours > 0),
  max_consecutive_workdays integer not null default 6 check (max_consecutive_workdays between 1 and 31),
  min_recovery_hours numeric(5, 2) not null default 11,
  allow_workload_override boolean not null default true,
  -- Validation requirements
  require_second_reviewer_high_impact boolean not null default true,
  min_confidence_for_auto_progress app.confidence_level not null default 'medium_confidence',
  min_independent_sources_high_impact integer not null default 2 check (min_independent_sources_high_impact >= 1),
  evidence_retention_days integer not null default 3650 check (evidence_retention_days >= 30),
  -- Reliability weights: must sum to 1.0 (enforced by trigger below)
  reliability_weights jsonb not null default jsonb_build_object(
    'quality', 0.30,
    'completion_consistency', 0.20,
    'punctuality', 0.15,
    'evidence_integrity', 0.15,
    'procedure_compliance', 0.10,
    'long_term_consistency', 0.10
  ),
  reliability_weights_are_pilot_defaults boolean not null default true,
  -- Feature toggles
  ai_assistant_enabled boolean not null default true,
  billing_enforcement_enabled boolean not null default false,
  updated_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workload_thresholds_ordered check (
    workload_warning_hours <= workload_critical_hours
    and workload_critical_hours <= workload_block_hours
  )
);

comment on column public.organisation_settings.reliability_weights is
  'Pilot default weights (quality 30, completion 20, punctuality 15, evidence 15, procedure 10, long-term 10). Editable per organisation; must sum to 1.';
comment on column public.organisation_settings.workload_warning_hours is
  'Pilot threshold, NOT a universal legal limit. Each organisation must set values matching its own jurisdiction and agreements.';

create or replace function app.check_reliability_weights()
returns trigger
language plpgsql
as $$
declare
  total numeric;
  required text[] := array['quality', 'completion_consistency', 'punctuality',
                           'evidence_integrity', 'procedure_compliance', 'long_term_consistency'];
  key text;
begin
  foreach key in array required loop
    if not (new.reliability_weights ? key) then
      raise exception 'reliability_weights is missing required factor "%"', key
        using errcode = 'check_violation';
    end if;
  end loop;

  select sum(value::numeric) into total
  from jsonb_each_text(new.reliability_weights);

  if total is null or abs(total - 1.0) > 0.0001 then
    raise exception 'reliability_weights must sum to 1.0 (got %)', coalesce(total, 0)
      using errcode = 'check_violation';
  end if;

  if tg_op = 'UPDATE' and new.reliability_weights is distinct from old.reliability_weights then
    new.reliability_weights_are_pilot_defaults := false;
  end if;

  return new;
end;
$$;

create trigger organisation_settings_weights
  before insert or update on public.organisation_settings
  for each row execute function app.check_reliability_weights();

create trigger organisation_settings_touch before update on public.organisation_settings
  for each row execute function app.touch_updated_at();

-- Create default settings whenever an organisation is created.
create or replace function app.create_default_org_settings()
returns trigger
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
begin
  insert into public.organisation_settings (organisation_id)
  values (new.id)
  on conflict (organisation_id) do nothing;
  return new;
end;
$$;

create trigger organisations_default_settings
  after insert on public.organisations
  for each row execute function app.create_default_org_settings();

-- ---------------------------------------------------------------------
-- work_schedules: contracted availability per member
-- ---------------------------------------------------------------------
create table public.work_schedules (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  weekly_hours numeric(5, 2) not null default 40 check (weekly_hours between 0 and 80),
  monthly_hours_target numeric(6, 2) not null default 160 check (monthly_hours_target >= 0),
  available_from time not null default '09:00',
  available_to time not null default '18:00',
  works_nights boolean not null default false,
  working_days integer[] not null default array[1, 2, 3, 4, 5],
  effective_from date not null default current_date,
  effective_to date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index work_schedules_by_user on public.work_schedules (organisation_id, user_id);
create trigger work_schedules_touch before update on public.work_schedules
  for each row execute function app.touch_updated_at();
