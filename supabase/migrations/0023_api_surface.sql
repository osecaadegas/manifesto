-- =====================================================================
-- MANIFESTO PLATFORM - 0023 API surface
-- PostgREST only exposes the `public` schema. The read models and gates
-- live in `app` (so they cannot be called directly by a client unless we
-- choose to publish them); this file publishes exactly the ones the
-- application needs, and nothing else.
--
-- Every wrapper is a thin pass-through: the security check stays in the
-- underlying `app.*` function.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Dashboards
-- ---------------------------------------------------------------------
create or replace function public.professional_dashboard(
  p_organisation_id uuid,
  p_user_id uuid default null
)
returns jsonb
language sql
stable
security invoker
set search_path = public, app, pg_temp
as $$ select app.professional_dashboard(p_organisation_id, p_user_id); $$;

create or replace function public.manager_dashboard(p_organisation_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public, app, pg_temp
as $$ select app.manager_dashboard(p_organisation_id); $$;

create or replace function public.auditor_dashboard(p_organisation_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public, app, pg_temp
as $$ select app.auditor_dashboard(p_organisation_id); $$;

create or replace function public.organisation_dashboard(p_organisation_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public, app, pg_temp
as $$ select app.organisation_dashboard(p_organisation_id); $$;

create or replace function public.platform_dashboard()
returns jsonb
language sql
stable
security invoker
set search_path = public, app, pg_temp
as $$ select app.platform_dashboard(); $$;

-- ---------------------------------------------------------------------
-- Read models used directly by screens
-- ---------------------------------------------------------------------
create or replace function public.workload_snapshot(
  p_organisation_id uuid,
  p_user_id uuid,
  p_reference_date date default current_date
)
returns setof record
language sql
stable
security invoker
set search_path = public, app, pg_temp
as $$ select * from app.workload_snapshot(p_organisation_id, p_user_id, coalesce(p_reference_date, current_date)); $$;

-- Typed variant (PostgREST needs a concrete row type).
drop function if exists public.workload_snapshot(uuid, uuid, date);

create or replace function public.workload_snapshot(
  p_organisation_id uuid,
  p_user_id uuid,
  p_reference_date date default current_date
)
returns table (
  period_start date, period_end date,
  assigned_hours numeric, worked_hours numeric, overtime_hours numeric, night_hours numeric,
  total_hours numeric, cross_org_hours numeric, consecutive_workdays integer,
  warning_hours numeric, critical_hours numeric, block_hours numeric,
  level app.workload_alert_level, percent_of_block numeric
)
language sql
stable
security invoker
set search_path = public, app, pg_temp
as $$ select * from app.workload_snapshot(p_organisation_id, p_user_id, coalesce(p_reference_date, current_date)); $$;

create or replace function public.check_workload_for_assignment(
  p_organisation_id uuid,
  p_user_id uuid,
  p_additional_hours numeric default 0
)
returns table (
  allowed boolean, level app.workload_alert_level,
  current_hours numeric, projected_hours numeric, threshold_hours numeric, message text
)
language sql
stable
security invoker
set search_path = public, app, pg_temp
as $$ select * from app.check_workload_for_assignment(p_organisation_id, p_user_id, coalesce(p_additional_hours, 0)); $$;

create or replace function public.calculate_tier(p_organisation_id uuid, p_user_id uuid)
returns table (
  tier app.tier_code, sublevel app.tier_sublevel, composite_score numeric, factors jsonb,
  confidence app.confidence_level, is_provisional boolean, rule_version_id uuid,
  rule_version_label text, factors_not_considered jsonb, blocking_reasons jsonb
)
language sql
stable
security invoker
set search_path = public, app, pg_temp
as $$ select * from app.calculate_tier(p_organisation_id, p_user_id); $$;

create or replace function public.calculate_reliability(p_organisation_id uuid, p_user_id uuid)
returns table (score numeric, factors jsonb, weights jsonb, sample_size integer, is_provisional boolean)
language sql
stable
security invoker
set search_path = public, app, pg_temp
as $$ select * from app.calculate_reliability(p_organisation_id, p_user_id); $$;

create or replace function public.calculate_evidence_confidence(p_submission_id uuid)
returns table (level app.confidence_level, score numeric, breakdown jsonb)
language sql
stable
security invoker
set search_path = public, app, pg_temp
as $$ select * from app.calculate_evidence_confidence(p_submission_id); $$;

create or replace function public.suggest_development(p_organisation_id uuid, p_user_id uuid)
returns table (suggestion_type text, skill_id uuid, skill_name text, detail text, priority integer)
language sql
stable
security invoker
set search_path = public, app, pg_temp
as $$ select * from app.suggest_development(p_organisation_id, p_user_id); $$;

create or replace function public.pilot_kpis(
  p_organisation_id uuid,
  p_from date default (current_date - 90),
  p_to date default current_date,
  p_department_id uuid default null,
  p_team_id uuid default null
)
returns table (metric_key text, metric_value numeric, sample_size integer, unit text, description text)
language sql
stable
security invoker
set search_path = public, app, pg_temp
as $$
  select * from app.pilot_kpis(
    p_organisation_id,
    coalesce(p_from, current_date - 90),
    coalesce(p_to, current_date),
    p_department_id,
    p_team_id
  );
$$;

create or replace function public.effective_entitlements(p_organisation_id uuid)
returns table (
  plan_code text, status app.subscription_status, enforcement_enabled boolean,
  seat_limit integer, storage_limit_mb numeric, features jsonb
)
language sql
stable
security invoker
set search_path = public, app, pg_temp
as $$ select * from app.effective_entitlements(p_organisation_id); $$;

grant execute on function
  public.professional_dashboard(uuid, uuid),
  public.manager_dashboard(uuid),
  public.auditor_dashboard(uuid),
  public.organisation_dashboard(uuid),
  public.platform_dashboard(),
  public.workload_snapshot(uuid, uuid, date),
  public.check_workload_for_assignment(uuid, uuid, numeric),
  public.calculate_tier(uuid, uuid),
  public.calculate_reliability(uuid, uuid),
  public.calculate_evidence_confidence(uuid),
  public.suggest_development(uuid, uuid),
  public.pilot_kpis(uuid, date, date, uuid, uuid),
  public.effective_entitlements(uuid)
to authenticated;

-- ---------------------------------------------------------------------
-- Sensible notification defaults for a new member.
-- In-app is on by default; email and push stay off until a provider is
-- configured and the user opts in.
-- ---------------------------------------------------------------------
create or replace function app.seed_notification_preferences()
returns trigger
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  v_kinds text[] := array[
    'task_assigned', 'deadline_approaching', 'task_overdue', 'evidence_requested',
    'submission_received', 'submission_validated', 'submission_rejected', 'correction_requested',
    'tier_reviewed', 'reliability_changed', 'workload_warning', 'dispute_opened',
    'dispute_message', 'dispute_resolved', 'auditor_assigned', 'non_decision_opened',
    'skill_validated', 'development_milestone'
  ];
  -- Prefixed to avoid colliding with notification_preferences.kind.
  v_kind text;
begin
  if new.user_id is null then
    return new;
  end if;

  foreach v_kind in array v_kinds loop
    insert into public.notification_preferences (user_id, organisation_id, kind, channel, is_enabled)
    values (new.user_id, new.organisation_id, v_kind, 'in_app', true)
    on conflict (user_id, organisation_id, kind, channel) do nothing;
  end loop;

  return new;
end;
$$;

create trigger memberships_seed_notification_preferences
  after insert on public.organisation_memberships
  for each row execute function app.seed_notification_preferences();

-- ---------------------------------------------------------------------
-- Scheduled maintenance entry point.
-- Wire to pg_cron (or an external scheduler) once per day.
-- ---------------------------------------------------------------------
create or replace function public.run_daily_maintenance()
returns jsonb
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  expired_skills integer;
  deadline_warnings integer := 0;
  task_row record;
begin
  -- Expiry is a factual state change, never a penalty.
  expired_skills := app.expire_due_skills();

  -- Warn about deadlines inside 48 hours, once per task.
  for task_row in
    select t.id, t.title, t.organisation_id, ta.user_id
    from public.tasks t
    join public.task_assignments ta on ta.task_id = t.id and ta.unassigned_at is null
    where t.due_at between now() and now() + interval '48 hours'
      and t.status in ('assigned', 'accepted', 'in_progress', 'blocked')
      and not exists (
        select 1 from public.notifications n
        where n.entity_id = t.id
          and n.kind = 'deadline_approaching'
          and n.created_at > now() - interval '24 hours'
      )
  loop
    perform app.notify(
      task_row.organisation_id, task_row.user_id, 'deadline_approaching',
      'Prazo a aproximar-se',
      format('A tarefa "%s" tem prazo nas próximas 48 horas.', task_row.title),
      'task', task_row.id, 'warning'
    );
    deadline_warnings := deadline_warnings + 1;
  end loop;

  return jsonb_build_object(
    'expired_skills', expired_skills,
    'deadline_warnings', deadline_warnings,
    'ran_at', now()
  );
end;
$$;

revoke execute on function public.run_daily_maintenance() from authenticated, anon;
grant execute on function public.run_daily_maintenance() to service_role;

comment on function public.run_daily_maintenance() is
  'Daily job: expires due skills and sends deadline warnings. Service role only.';
