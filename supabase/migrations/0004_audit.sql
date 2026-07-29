-- =====================================================================
-- MANIFESTO PLATFORM - 0004 Audit & security events
-- Append-only. Nobody (including owners and platform admins) may edit or
-- delete an audit record through the API.
-- =====================================================================

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid references public.organisations (id) on delete set null,
  actor_id uuid references public.profiles (id) on delete set null,
  actor_role app.membership_role,
  -- Set when the action was performed through audited support impersonation.
  impersonated_by uuid references public.profiles (id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  previous_values jsonb,
  new_values jsonb,
  reason text,
  request_ip inet,
  request_user_agent text,
  correlation_id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now()
);

comment on table public.audit_logs is
  'Append-only audit trail. Enforced by trigger: UPDATE and DELETE always raise.';

create index audit_logs_by_org_time on public.audit_logs (organisation_id, created_at desc);
create index audit_logs_by_entity on public.audit_logs (entity_type, entity_id, created_at desc);
create index audit_logs_by_actor on public.audit_logs (actor_id, created_at desc);
create index audit_logs_by_correlation on public.audit_logs (correlation_id);

create trigger audit_logs_append_only
  before update or delete on public.audit_logs
  for each row execute function app.forbid_mutation();

-- Truncate is a table-level operation and needs its own guard.
create trigger audit_logs_no_truncate
  before truncate on public.audit_logs
  execute function app.forbid_mutation();

-- ---------------------------------------------------------------------
-- security_events: authentication and abuse signals
-- ---------------------------------------------------------------------
create table public.security_events (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid references public.organisations (id) on delete set null,
  user_id uuid references public.profiles (id) on delete set null,
  kind app.security_event_kind not null,
  severity text not null default 'info' check (severity in ('info', 'warning', 'critical')),
  description text,
  metadata jsonb not null default '{}'::jsonb,
  request_ip inet,
  request_user_agent text,
  created_at timestamptz not null default now()
);

create index security_events_by_time on public.security_events (created_at desc);
create index security_events_by_user on public.security_events (user_id, created_at desc);

create trigger security_events_append_only
  before update or delete on public.security_events
  for each row execute function app.forbid_mutation();

-- ---------------------------------------------------------------------
-- Central audit writer.
-- SECURITY DEFINER so that callers can append (but never rewrite) entries.
-- ---------------------------------------------------------------------
create or replace function app.write_audit(
  p_organisation_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_previous jsonb default null,
  p_new jsonb default null,
  p_reason text default null,
  p_correlation_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  new_id uuid;
  actor uuid := app.current_user_id();
  actor_role app.membership_role;
begin
  if p_organisation_id is not null and actor is not null then
    select m.role into actor_role
    from public.organisation_memberships m
    where m.organisation_id = p_organisation_id
      and m.user_id = actor
      and m.status = 'active'
    order by array_position(
      array['org_owner', 'manager', 'auditor', 'mentor', 'professional']::app.membership_role[],
      m.role
    )
    limit 1;
  end if;

  insert into public.audit_logs (
    organisation_id, actor_id, actor_role, action, entity_type, entity_id,
    previous_values, new_values, reason, correlation_id,
    impersonated_by, request_ip, request_user_agent
  )
  values (
    p_organisation_id, actor, actor_role, p_action, p_entity_type, p_entity_id,
    p_previous, p_new, p_reason, coalesce(p_correlation_id, gen_random_uuid()),
    nullif(current_setting('app.impersonated_by', true), '')::uuid,
    nullif(current_setting('app.request_ip', true), '')::inet,
    nullif(current_setting('app.request_user_agent', true), '')
  )
  returning id into new_id;

  return new_id;
end;
$$;

grant execute on function app.write_audit(uuid, text, text, uuid, jsonb, jsonb, text, uuid)
  to authenticated, service_role;

-- Generic row-change auditor usable as an AFTER trigger on any table.
-- Arguments: TG_ARGV[0] = entity type label, TG_ARGV[1] = organisation column.
create or replace function app.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  entity_label text := tg_argv[0];
  org_column text := coalesce(tg_argv[1], 'organisation_id');
  org_id uuid;
  rec jsonb;
  entity_id uuid;
begin
  rec := to_jsonb(coalesce(new, old));
  if rec ? org_column then
    org_id := (rec ->> org_column)::uuid;
  end if;
  entity_id := (rec ->> 'id')::uuid;

  perform app.write_audit(
    org_id,
    entity_label || '.' || lower(tg_op),
    entity_label,
    entity_id,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) else null end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) else null end
  );

  return coalesce(new, old);
end;
$$;

-- ---------------------------------------------------------------------
-- RLS: audit logs are readable by reviewers of the organisation.
-- Nobody may write directly; only app.write_audit (security definer) may.
-- ---------------------------------------------------------------------
alter table public.audit_logs enable row level security;
alter table public.audit_logs force row level security;
alter table public.security_events enable row level security;
alter table public.security_events force row level security;

grant select on public.audit_logs to authenticated;
grant select on public.security_events to authenticated;

create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (
    app.is_platform_admin()
    or (organisation_id is not null
        and app.has_role(organisation_id, array['org_owner', 'auditor']::app.membership_role[]))
    or actor_id = app.current_user_id()
  );

comment on policy audit_logs_select on public.audit_logs is
  'Owners and auditors see the organisation trail; every user can always see their own actions.';

create policy security_events_select on public.security_events
  for select to authenticated
  using (
    app.is_platform_admin()
    or user_id = app.current_user_id()
    or (organisation_id is not null and app.is_org_admin(organisation_id))
  );

-- ---------------------------------------------------------------------
-- Impersonation sessions (audited support mode)
-- ---------------------------------------------------------------------
create table public.impersonation_sessions (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid not null references public.profiles (id) on delete cascade,
  target_user_id uuid not null references public.profiles (id) on delete cascade,
  organisation_id uuid references public.organisations (id) on delete set null,
  reason text not null check (length(btrim(reason)) >= 10),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  actions_performed integer not null default 0
);

comment on table public.impersonation_sessions is
  'Support mode. Requires a written reason; every action performed while impersonating is tagged in audit_logs.impersonated_by.';

alter table public.impersonation_sessions enable row level security;
alter table public.impersonation_sessions force row level security;
grant select on public.impersonation_sessions to authenticated;

create policy impersonation_select on public.impersonation_sessions
  for select to authenticated
  using (app.is_platform_admin() or target_user_id = app.current_user_id());

comment on policy impersonation_select on public.impersonation_sessions is
  'A user can always see when their account was accessed through support mode.';
