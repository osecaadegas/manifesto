-- =====================================================================
-- MANIFESTO PLATFORM - 0003 Tenancy RLS
-- Default deny. Access is granted only through explicit policies.
-- Rule: every business row is reachable only via an active membership
-- of the owning organisation (or the platform admin flag).
-- =====================================================================

alter table public.profiles                enable row level security;
alter table public.organisations           enable row level security;
alter table public.organisation_memberships enable row level security;
alter table public.departments             enable row level security;
alter table public.locations               enable row level security;
alter table public.teams                   enable row level security;
alter table public.team_members            enable row level security;
alter table public.organisation_settings   enable row level security;
alter table public.work_schedules          enable row level security;

-- Force RLS also for table owners in local/test environments, so tests
-- cannot pass by accident through ownership privileges.
alter table public.profiles                force row level security;
alter table public.organisations           force row level security;
alter table public.organisation_memberships force row level security;
alter table public.departments             force row level security;
alter table public.locations               force row level security;
alter table public.teams                   force row level security;
alter table public.team_members            force row level security;
alter table public.organisation_settings   force row level security;
alter table public.work_schedules          force row level security;

-- ---------------------------------------------------------------------
-- Privileged context detection.
-- `current_user` follows SET ROLE, so it is the reliable way to tell an
-- end-user request (role `authenticated`/`anon`) apart from a trusted
-- context (service role, migration, SECURITY DEFINER owner).
-- `session_user` must NOT be used: under Supabase's connection pooling the
-- session user is `authenticator`, and locally it is `postgres`, in both
-- cases regardless of the role the request actually runs as.
-- ---------------------------------------------------------------------
create or replace function app.is_privileged_context()
returns boolean
language sql
stable
as $$
  select current_user not in ('authenticated', 'anon');
$$;

grant execute on function app.is_privileged_context() to authenticated, anon, service_role;

-- Table privileges. RLS narrows these further; without a policy nothing passes.
-- profiles: UPDATE is granted column-by-column so that privilege columns
-- (is_platform_admin, technical_id) can never be targeted by a client at all,
-- independently of the trigger guard below (defence in depth).
grant select, insert on public.profiles to authenticated;
grant update (
  display_name, headline, avatar_url, locale, theme, timezone,
  onboarding_completed_at, terms_accepted_at, privacy_accepted_at,
  cross_org_workload_consent, neutral_profile_mode, deletion_requested_at, updated_at
) on public.profiles to authenticated;

grant select, insert on public.organisations to authenticated;
grant update (
  name, accent_color, logo_url, default_locale, timezone, updated_at
) on public.organisations to authenticated;
grant select, insert, update, delete on public.organisation_memberships to authenticated;
grant select, insert, update, delete on public.departments to authenticated;
grant select, insert, update, delete on public.locations to authenticated;
grant select, insert, update, delete on public.teams to authenticated;
grant select, insert, update, delete on public.team_members to authenticated;
grant select, insert, update on public.organisation_settings to authenticated;
grant select, insert, update, delete on public.work_schedules to authenticated;

-- The anonymous role may issue SELECTs, but every policy below is restricted
-- to `authenticated`, so RLS returns an empty set rather than a raw
-- "permission denied" error. RLS stays the single point of enforcement.
grant select on
  public.profiles, public.organisations, public.organisation_memberships,
  public.departments, public.locations, public.teams, public.team_members,
  public.organisation_settings, public.work_schedules
to anon;

-- ---------------------------------------------------------------------
-- profiles
-- Visible to yourself, and to colleagues who share an organisation.
-- ---------------------------------------------------------------------
create or replace function app.shares_organisation(other_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select exists (
    select 1
    from public.organisation_memberships mine
    join public.organisation_memberships theirs
      on theirs.organisation_id = mine.organisation_id
    where mine.user_id = app.current_user_id()
      and mine.status = 'active'
      and theirs.user_id = other_user
      and theirs.status = 'active'
  );
$$;
grant execute on function app.shares_organisation(uuid) to authenticated, service_role;

create policy profiles_select on public.profiles
  for select to authenticated
  using (
    id = app.current_user_id()
    or app.is_platform_admin()
    or app.shares_organisation(id)
  );

create policy profiles_insert_self on public.profiles
  for insert to authenticated
  with check (id = app.current_user_id());

create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = app.current_user_id())
  with check (id = app.current_user_id());

-- Privilege escalation guard: a user must never grant themselves platform admin.
create or replace function app.protect_profile_privileges()
returns trigger
language plpgsql
as $$
begin
  if new.is_platform_admin is distinct from old.is_platform_admin
     and not app.is_privileged_context() then
    raise exception 'is_platform_admin can only be changed by the service role'
      using errcode = 'insufficient_privilege';
  end if;
  -- technical_id is an immutable pseudonymous handle.
  if new.technical_id is distinct from old.technical_id then
    raise exception 'technical_id is immutable' using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

create trigger profiles_protect_privileges
  before update on public.profiles
  for each row execute function app.protect_profile_privileges();

-- ---------------------------------------------------------------------
-- organisations
-- ---------------------------------------------------------------------
create policy organisations_select on public.organisations
  for select to authenticated
  using (app.is_member(id));

-- Any authenticated user may create an organisation (they become the owner
-- through the create_organisation RPC, which inserts the membership).
create policy organisations_insert on public.organisations
  for insert to authenticated
  with check (created_by = app.current_user_id());

create policy organisations_update on public.organisations
  for update to authenticated
  using (app.is_org_admin(id))
  with check (app.is_org_admin(id));

-- Only the platform may suspend/close an organisation.
create or replace function app.protect_organisation_status()
returns trigger
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
begin
  if new.status is distinct from old.status
     and not app.is_platform_admin()
     and not app.is_privileged_context() then
    raise exception 'organisation status can only be changed by a platform administrator'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

create trigger organisations_protect_status
  before update on public.organisations
  for each row execute function app.protect_organisation_status();

-- ---------------------------------------------------------------------
-- organisation_memberships
-- Members see the roster of their organisations; owners manage it.
-- ---------------------------------------------------------------------
create policy memberships_select on public.organisation_memberships
  for select to authenticated
  using (user_id = app.current_user_id() or app.is_member(organisation_id));

create policy memberships_insert on public.organisation_memberships
  for insert to authenticated
  with check (app.is_org_admin(organisation_id));

create policy memberships_update on public.organisation_memberships
  for update to authenticated
  using (app.is_org_admin(organisation_id))
  with check (app.is_org_admin(organisation_id));

create policy memberships_delete on public.organisation_memberships
  for delete to authenticated
  using (app.is_org_admin(organisation_id));

-- An owner must never be able to remove the last remaining active owner.
create or replace function app.protect_last_owner()
returns trigger
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  remaining integer;
  target_org uuid;
begin
  target_org := coalesce(old.organisation_id, new.organisation_id);

  if tg_op = 'UPDATE'
     and old.role = 'org_owner'
     and new.role = 'org_owner'
     and new.status = 'active' then
    return new;
  end if;

  if old.role <> 'org_owner' or old.status <> 'active' then
    return coalesce(new, old);
  end if;

  select count(*) into remaining
  from public.organisation_memberships m
  where m.organisation_id = target_org
    and m.role = 'org_owner'
    and m.status = 'active'
    and m.id <> old.id;

  if remaining = 0 then
    raise exception 'An organisation must keep at least one active owner'
      using errcode = 'restrict_violation';
  end if;

  return coalesce(new, old);
end;
$$;

create trigger memberships_protect_last_owner
  before update or delete on public.organisation_memberships
  for each row execute function app.protect_last_owner();

-- ---------------------------------------------------------------------
-- departments / locations / teams / team_members
-- Read: any member. Write: owners and managers.
-- ---------------------------------------------------------------------
create policy departments_select on public.departments
  for select to authenticated using (app.is_member(organisation_id));
create policy departments_write on public.departments
  for all to authenticated
  using (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]))
  with check (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]));

create policy locations_select on public.locations
  for select to authenticated using (app.is_member(organisation_id));
create policy locations_write on public.locations
  for all to authenticated
  using (app.is_org_admin(organisation_id))
  with check (app.is_org_admin(organisation_id));

create policy teams_select on public.teams
  for select to authenticated using (app.is_member(organisation_id));
create policy teams_write on public.teams
  for all to authenticated
  using (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]))
  with check (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]));

create policy team_members_select on public.team_members
  for select to authenticated using (app.is_member(organisation_id));
create policy team_members_write on public.team_members
  for all to authenticated
  using (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]))
  with check (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]));

-- ---------------------------------------------------------------------
-- organisation_settings
-- Everyone in the organisation may read the rules that govern them
-- (transparency requirement); only owners may change them.
-- ---------------------------------------------------------------------
create policy organisation_settings_select on public.organisation_settings
  for select to authenticated using (app.is_member(organisation_id));
create policy organisation_settings_insert on public.organisation_settings
  for insert to authenticated with check (app.is_org_admin(organisation_id));
create policy organisation_settings_update on public.organisation_settings
  for update to authenticated
  using (app.is_org_admin(organisation_id))
  with check (app.is_org_admin(organisation_id));

-- ---------------------------------------------------------------------
-- work_schedules
-- Own schedule readable by the worker; managers/owners manage them.
-- ---------------------------------------------------------------------
create policy work_schedules_select on public.work_schedules
  for select to authenticated
  using (
    user_id = app.current_user_id()
    or app.has_role(organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[])
  );
create policy work_schedules_write on public.work_schedules
  for all to authenticated
  using (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]))
  with check (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]));
