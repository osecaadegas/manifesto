-- =====================================================================
-- MANIFESTO PLATFORM - 0005 Tenancy RPC
-- Privileged operations exposed as auditable, server-side functions.
-- The client never writes memberships or roles directly.
-- =====================================================================

-- ---------------------------------------------------------------------
-- handle_new_user: create the profile row for a new auth identity.
-- On Supabase this is wired to a trigger on auth.users.
-- ---------------------------------------------------------------------
create or replace function app.generate_technical_id()
returns text
language plpgsql
volatile
as $$
declare
  candidate text;
begin
  loop
    candidate := 'MP-' || upper(substr(encode(gen_random_bytes(5), 'hex'), 1, 8));
    exit when not exists (select 1 from public.profiles p where p.technical_id = candidate);
  end loop;
  return candidate;
end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
begin
  insert into public.profiles (id, technical_id, display_name, locale)
  values (
    new.id,
    app.generate_technical_id(),
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
      split_part(new.email, '@', 1)
    ),
    coalesce(nullif(new.raw_user_meta_data ->> 'locale', ''), 'pt')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- create_organisation: creates org + owner membership + settings.
-- Runs as SECURITY DEFINER because the caller has no membership yet.
-- ---------------------------------------------------------------------
create or replace function public.create_organisation(
  p_name text,
  p_slug text default null,
  p_accent_color text default '#2563eb',
  p_timezone text default 'Europe/Lisbon'
)
returns public.organisations
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  org public.organisations;
  base_slug text;
  final_slug text;
  suffix integer := 0;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_name, ''))) < 2 then
    raise exception 'Organisation name must have at least 2 characters' using errcode = 'check_violation';
  end if;

  base_slug := coalesce(nullif(btrim(p_slug), ''), lower(btrim(p_name)));
  base_slug := regexp_replace(base_slug, '[^a-zA-Z0-9]+', '-', 'g');
  base_slug := btrim(lower(base_slug), '-');
  if length(base_slug) < 3 then
    base_slug := base_slug || '-org';
  end if;
  base_slug := substr(base_slug, 1, 40);
  final_slug := base_slug;

  while exists (select 1 from public.organisations o where o.slug = final_slug) loop
    suffix := suffix + 1;
    final_slug := base_slug || '-' || suffix;
  end loop;

  insert into public.organisations (name, slug, accent_color, timezone, created_by, status)
  values (btrim(p_name), final_slug, coalesce(p_accent_color, '#2563eb'),
          coalesce(p_timezone, 'Europe/Lisbon'), actor, 'trial')
  returning * into org;

  insert into public.organisation_memberships (organisation_id, user_id, role, status, joined_at)
  values (org.id, actor, 'org_owner', 'active', now());

  perform app.write_audit(org.id, 'organisation.created', 'organisation', org.id,
                          null, to_jsonb(org), 'Organisation created by founder');

  return org;
end;
$$;

grant execute on function public.create_organisation(text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- Invitations
-- ---------------------------------------------------------------------
create table public.organisation_invitations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  email text not null check (position('@' in email) > 1),
  role app.membership_role not null,
  department_id uuid references public.departments (id) on delete set null,
  team_id uuid references public.teams (id) on delete set null,
  job_title text,
  token_hash text not null unique,
  invited_by uuid not null references public.profiles (id) on delete cascade,
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz,
  accepted_by uuid references public.profiles (id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on column public.organisation_invitations.token_hash is
  'SHA-256 of the invitation token. The plaintext token is returned once, to the inviter, and never stored.';

create index invitations_by_org on public.organisation_invitations (organisation_id)
  where accepted_at is null and revoked_at is null;
create index invitations_by_email on public.organisation_invitations (lower(email));

create trigger invitations_touch before update on public.organisation_invitations
  for each row execute function app.touch_updated_at();

alter table public.organisation_invitations enable row level security;
alter table public.organisation_invitations force row level security;
grant select on public.organisation_invitations to authenticated;

create policy invitations_select on public.organisation_invitations
  for select to authenticated
  using (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]));

-- A super admin must not silently create owners; role escalation is explicit.
create or replace function public.invite_member(
  p_organisation_id uuid,
  p_email text,
  p_role app.membership_role,
  p_job_title text default null,
  p_department_id uuid default null,
  p_team_id uuid default null
)
returns table (invitation_id uuid, token text)
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  raw_token text;
  invitation public.organisation_invitations;
  seat_limit integer;
  seats_used integer;
begin
  if not app.has_role(p_organisation_id, array['org_owner', 'manager']::app.membership_role[]) then
    raise exception 'Only owners and managers may invite members' using errcode = 'insufficient_privilege';
  end if;

  -- Managers may not mint owners or auditors: separation of duties.
  if p_role in ('org_owner', 'auditor', 'super_admin')
     and not app.is_org_admin(p_organisation_id) then
    raise exception 'Only an organisation owner may invite the role %', p_role
      using errcode = 'insufficient_privilege';
  end if;

  if p_role = 'super_admin' then
    raise exception 'Platform administrators cannot be created through an organisation invitation'
      using errcode = 'insufficient_privilege';
  end if;

  if exists (
    select 1
    from public.organisation_memberships m
    join public.profiles pr on pr.id = m.user_id
    join auth.users u on u.id = pr.id
    where m.organisation_id = p_organisation_id
      and lower(u.email) = lower(btrim(p_email))
      and m.status = 'active'
      and m.role = p_role
  ) then
    raise exception 'This person already holds the role % in the organisation', p_role
      using errcode = 'unique_violation';
  end if;

  -- Seat entitlement check (no-op while billing enforcement is disabled).
  select e.seat_limit into seat_limit from app.effective_entitlements(p_organisation_id) e;
  if seat_limit is not null then
    select count(distinct m.user_id) into seats_used
    from public.organisation_memberships m
    where m.organisation_id = p_organisation_id and m.status = 'active';
    if seats_used >= seat_limit then
      raise exception 'Seat limit reached for this plan (% seats). Upgrade to invite more members.', seat_limit
        using errcode = 'check_violation';
    end if;
  end if;

  raw_token := encode(gen_random_bytes(32), 'hex');

  insert into public.organisation_invitations (
    organisation_id, email, role, job_title, department_id, team_id, token_hash, invited_by
  )
  values (
    p_organisation_id, lower(btrim(p_email)), p_role, p_job_title, p_department_id, p_team_id,
    encode(digest(raw_token, 'sha256'), 'hex'), actor
  )
  returning * into invitation;

  perform app.write_audit(p_organisation_id, 'membership.invited', 'organisation_invitation', invitation.id,
                          null, jsonb_build_object('email', invitation.email, 'role', invitation.role),
                          'Invitation issued');

  return query select invitation.id, raw_token;
end;
$$;

grant execute on function public.invite_member(uuid, text, app.membership_role, text, uuid, uuid) to authenticated;

-- Accept an invitation using the plaintext token.
create or replace function public.accept_invitation(p_token text)
returns public.organisation_memberships
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  invitation public.organisation_invitations;
  membership public.organisation_memberships;
  actor_email text;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = 'insufficient_privilege';
  end if;

  select * into invitation
  from public.organisation_invitations
  where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex');

  if invitation.id is null then
    raise exception 'Invitation not found' using errcode = 'no_data_found';
  end if;
  if invitation.revoked_at is not null then
    raise exception 'This invitation was revoked' using errcode = 'check_violation';
  end if;
  if invitation.accepted_at is not null then
    raise exception 'This invitation was already used' using errcode = 'check_violation';
  end if;
  if invitation.expires_at < now() then
    raise exception 'This invitation has expired' using errcode = 'check_violation';
  end if;

  select lower(u.email) into actor_email from auth.users u where u.id = actor;
  if actor_email is distinct from lower(invitation.email) then
    raise exception 'This invitation was issued to a different email address'
      using errcode = 'insufficient_privilege';
  end if;

  insert into public.organisation_memberships (
    organisation_id, user_id, role, status, job_title, invited_by, invited_at, joined_at
  )
  values (
    invitation.organisation_id, actor, invitation.role, 'active', invitation.job_title,
    invitation.invited_by, invitation.created_at, now()
  )
  on conflict (organisation_id, user_id, role) where user_id is not null
  do update set status = 'active', joined_at = coalesce(public.organisation_memberships.joined_at, now())
  returning * into membership;

  if invitation.team_id is not null then
    insert into public.team_members (organisation_id, team_id, user_id)
    values (invitation.organisation_id, invitation.team_id, actor)
    on conflict (team_id, user_id) do nothing;
  end if;

  update public.organisation_invitations
  set accepted_at = now(), accepted_by = actor
  where id = invitation.id;

  perform app.write_audit(invitation.organisation_id, 'membership.accepted', 'organisation_membership',
                          membership.id, null, to_jsonb(membership), 'Invitation accepted');

  return membership;
end;
$$;

grant execute on function public.accept_invitation(text) to authenticated;

create or replace function public.revoke_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  invitation public.organisation_invitations;
begin
  select * into invitation from public.organisation_invitations where id = p_invitation_id;
  if invitation.id is null then
    raise exception 'Invitation not found' using errcode = 'no_data_found';
  end if;
  if not app.has_role(invitation.organisation_id, array['org_owner', 'manager']::app.membership_role[]) then
    raise exception 'Not allowed' using errcode = 'insufficient_privilege';
  end if;

  update public.organisation_invitations set revoked_at = now() where id = p_invitation_id;
  perform app.write_audit(invitation.organisation_id, 'membership.invitation_revoked',
                          'organisation_invitation', p_invitation_id, to_jsonb(invitation), null, null);
end;
$$;

grant execute on function public.revoke_invitation(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- change_member_role: audited role changes with separation of duties.
-- ---------------------------------------------------------------------
create or replace function public.change_member_role(
  p_membership_id uuid,
  p_new_role app.membership_role,
  p_reason text
)
returns public.organisation_memberships
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  membership public.organisation_memberships;
  previous public.organisation_memberships;
begin
  select * into previous from public.organisation_memberships where id = p_membership_id;
  if previous.id is null then
    raise exception 'Membership not found' using errcode = 'no_data_found';
  end if;
  if not app.is_org_admin(previous.organisation_id) then
    raise exception 'Only an organisation owner may change roles' using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 5 then
    raise exception 'A written reason is required to change a role' using errcode = 'check_violation';
  end if;
  if p_new_role = 'super_admin' then
    raise exception 'Platform administrator cannot be assigned inside an organisation'
      using errcode = 'insufficient_privilege';
  end if;

  update public.organisation_memberships
  set role = p_new_role
  where id = p_membership_id
  returning * into membership;

  perform app.write_audit(previous.organisation_id, 'membership.role_changed', 'organisation_membership',
                          p_membership_id, to_jsonb(previous), to_jsonb(membership), p_reason);

  return membership;
end;
$$;

grant execute on function public.change_member_role(uuid, app.membership_role, text) to authenticated;

-- ---------------------------------------------------------------------
-- complete_onboarding
-- ---------------------------------------------------------------------
create or replace function public.complete_onboarding(
  p_display_name text,
  p_headline text default null,
  p_locale text default 'pt',
  p_timezone text default 'Europe/Lisbon',
  p_accept_terms boolean default false,
  p_accept_privacy boolean default false
)
returns public.profiles
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  updated public.profiles;
begin
  if actor is null then
    raise exception 'Authentication required' using errcode = 'insufficient_privilege';
  end if;
  if not (p_accept_terms and p_accept_privacy) then
    raise exception 'Terms and privacy policy must both be accepted' using errcode = 'check_violation';
  end if;

  update public.profiles
  set display_name = coalesce(nullif(btrim(p_display_name), ''), display_name),
      headline = coalesce(p_headline, headline),
      locale = coalesce(p_locale, locale),
      timezone = coalesce(p_timezone, timezone),
      terms_accepted_at = coalesce(terms_accepted_at, now()),
      privacy_accepted_at = coalesce(privacy_accepted_at, now()),
      onboarding_completed_at = coalesce(onboarding_completed_at, now())
  where id = actor
  returning * into updated;

  perform app.write_audit(null, 'profile.onboarding_completed', 'profile', actor, null,
                          jsonb_build_object('display_name', updated.display_name), null);

  return updated;
end;
$$;

grant execute on function public.complete_onboarding(text, text, text, text, boolean, boolean) to authenticated;
