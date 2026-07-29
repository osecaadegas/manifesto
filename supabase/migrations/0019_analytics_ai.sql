-- =====================================================================
-- MANIFESTO PLATFORM - 0019 Pilot analytics, AI logging, integrations
-- Analytics for the 12-18 month validation model, and a provider-agnostic
-- record of every AI interaction connected to a decision.
-- =====================================================================

create table public.pilot_groups (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null,
  kind text not null default 'pilot' check (kind in ('pilot', 'control')),
  description text,
  started_on date not null default current_date,
  ended_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, name)
);
create trigger pilot_groups_touch before update on public.pilot_groups
  for each row execute function app.touch_updated_at();

create table public.pilot_group_members (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  pilot_group_id uuid not null references public.pilot_groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  added_at timestamptz not null default now(),
  unique (pilot_group_id, user_id)
);

-- Point-in-time metric snapshots, so trends survive later data changes.
create table public.pilot_metrics (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  pilot_group_id uuid references public.pilot_groups (id) on delete set null,
  department_id uuid references public.departments (id) on delete set null,
  team_id uuid references public.teams (id) on delete set null,
  metric_key text not null,
  metric_value numeric not null,
  sample_size integer,
  period_start date not null,
  period_end date not null,
  metadata jsonb not null default '{}'::jsonb,
  captured_at timestamptz not null default now(),
  unique (organisation_id, pilot_group_id, department_id, team_id, metric_key, period_start, period_end)
);
create index pilot_metrics_by_key on public.pilot_metrics (organisation_id, metric_key, period_start desc);

-- ---------------------------------------------------------------------
-- Live pilot KPIs. Computed on demand so dashboards always show the
-- real database, never a cached approximation.
-- ---------------------------------------------------------------------
create or replace function app.pilot_kpis(
  p_organisation_id uuid,
  p_from date default (current_date - 90),
  p_to date default current_date,
  p_department_id uuid default null,
  p_team_id uuid default null
)
returns table (metric_key text, metric_value numeric, sample_size integer, unit text, description text)
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
begin
  if not app.is_member(p_organisation_id) then
    raise exception 'Sem acesso a esta organização' using errcode = 'insufficient_privilege';
  end if;

  return query
  with scoped_tasks as (
    select t.* from public.tasks t
    where t.organisation_id = p_organisation_id
      and t.created_at::date between p_from and p_to
      and (p_department_id is null or t.department_id = p_department_id)
      and (p_team_id is null or t.team_id = p_team_id)
  ),
  scoped_validations as (
    select v.*, t.due_at, t.created_at as task_created_at
    from public.validations v
    join scoped_tasks t on t.id = v.task_id
  ),
  first_assignment as (
    select ta.task_id, min(ta.assigned_at) as assigned_at
    from public.task_assignments ta
    join scoped_tasks t on t.id = ta.task_id
    group by ta.task_id
  )
  -- Time to assign a task (hours from creation to first assignment).
  select 'time_to_assign_hours'::text,
         round(coalesce(avg(extract(epoch from (fa.assigned_at - t.created_at)) / 3600), 0)::numeric, 2),
         count(*)::integer, 'horas'::text,
         'Tempo médio entre a criação e a atribuição de uma tarefa.'::text
  from first_assignment fa join scoped_tasks t on t.id = fa.task_id

  union all
  -- Time to complete (assignment -> submission).
  select 'time_to_complete_hours',
         round(coalesce(avg(extract(epoch from (t.submitted_at - fa.assigned_at)) / 3600), 0)::numeric, 2),
         count(*)::integer, 'horas',
         'Tempo médio entre a atribuição e a submissão.'
  from scoped_tasks t join first_assignment fa on fa.task_id = t.id
  where t.submitted_at is not null

  union all
  -- Time to validate evidence (submission -> decision).
  select 'time_to_validate_hours',
         round(coalesce(avg(extract(epoch from (v.created_at - s.submitted_at)) / 3600), 0)::numeric, 2),
         count(*)::integer, 'horas',
         'Tempo médio entre a submissão e a decisão de validação.'
  from scoped_validations v join public.submissions s on s.id = v.submission_id

  union all
  select 'task_completion_rate',
         round(coalesce(
           count(*) filter (where t.status = 'validated')::numeric
           / nullif(count(*) filter (where t.status not in ('draft', 'cancelled')), 0) * 100, 0), 1),
         count(*)::integer, '%',
         'Percentagem de tarefas validadas.'
  from scoped_tasks t

  union all
  select 'correction_rate',
         round(coalesce(
           count(*) filter (where v.decision = 'request_correction')::numeric
           / nullif(count(*), 0) * 100, 0), 1),
         count(*)::integer, '%',
         'Percentagem de decisões que pediram correção.'
  from scoped_validations v

  union all
  select 'dispute_rate',
         round(coalesce(
           (select count(*) from public.disputes d
             where d.organisation_id = p_organisation_id
               and d.created_at::date between p_from and p_to)::numeric
           / nullif((select count(*) from scoped_validations), 0) * 100, 0), 1),
         (select count(*)::integer from public.disputes d
           where d.organisation_id = p_organisation_id
             and d.created_at::date between p_from and p_to),
         '%',
         'Disputas por cada 100 decisões.'

  union all
  select 'dispute_resolution_days',
         round(coalesce((
           select avg(extract(epoch from (d.resolved_at - d.submitted_at)) / 86400)
           from public.disputes d
           where d.organisation_id = p_organisation_id and d.resolved_at is not null
             and d.created_at::date between p_from and p_to), 0)::numeric, 1),
         (select count(*)::integer from public.disputes d
           where d.organisation_id = p_organisation_id and d.resolved_at is not null),
         'dias',
         'Tempo médio de resolução de uma disputa.'

  union all
  select 'workload_violations',
         (select count(*) from public.workload_alerts wa
           where wa.organisation_id = p_organisation_id
             and wa.level in ('critical', 'blocking')
             and wa.created_at::date between p_from and p_to)::numeric,
         null::integer, 'ocorrências',
         'Alertas críticos ou bloqueios de carga de trabalho.'

  union all
  select 'non_decision_cases',
         (select count(*) from public.non_decision_cases n
           where n.organisation_id = p_organisation_id
             and n.created_at::date between p_from and p_to)::numeric,
         null::integer, 'casos',
         'Casos colocados em Não-Decisão.'

  union all
  -- The headline governance metric: how often a human overturned the system.
  select 'decisions_reversed_by_humans',
         (select count(*) from public.validations v
           where v.organisation_id = p_organisation_id and v.reversed_at is not null
             and v.created_at::date between p_from and p_to)::numeric,
         null::integer, 'decisões',
         'Decisões revertidas após revisão humana ou recurso.'

  union all
  select 'high_confidence_decision_rate',
         round(coalesce(
           count(*) filter (where v.confidence in ('high_confidence', 'verified'))::numeric
           / nullif(count(*), 0) * 100, 0), 1),
         count(*)::integer, '%',
         'Percentagem de decisões sustentadas por evidência de confiança elevada.'
  from scoped_validations v

  union all
  select 'manager_deadline_accuracy',
         round(coalesce(
           count(*) filter (where v.was_on_time)::numeric
           / nullif(count(*) filter (where v.was_on_time is not null), 0) * 100, 0), 1),
         count(*)::integer, '%',
         'Entregas dentro do prazo definido pelo gestor.'
  from scoped_validations v

  union all
  select 'deadline_changes_per_task',
         round(coalesce((
           select count(*)::numeric from public.audit_logs al
           where al.organisation_id = p_organisation_id
             and al.action = 'task.deadline_changed'
             and al.created_at::date between p_from and p_to)
           / nullif((select count(*) from scoped_tasks), 0), 0), 2),
         null::integer, 'alterações',
         'Alterações de prazo por tarefa (precisão de planeamento).'

  union all
  select 'skill_progressions',
         (select count(*) from public.skill_history sh
           where sh.organisation_id = p_organisation_id
             and sh.new_status in ('validated', 'advanced')
             and sh.created_at::date between p_from and p_to)::numeric,
         null::integer, 'progressões',
         'Competências que atingiram estado validado ou avançado.'

  union all
  select 'tier_progressions',
         (select count(*) from public.tier_history th
           where th.organisation_id = p_organisation_id
             and th.movement = 'progression'
             and th.created_at::date between p_from and p_to)::numeric,
         null::integer, 'progressões',
         'Subidas de Tier registadas.';
end;
$$;

grant execute on function app.pilot_kpis(uuid, date, date, uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- ai_interactions: every AI use connected to a decision is logged.
-- ---------------------------------------------------------------------
create table public.ai_interactions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null default 'none',
  model text,
  purpose text not null check (purpose in (
    'explain_task', 'explain_tier', 'summarise_evidence', 'identify_missing_documentation',
    'prepare_dispute', 'suggest_questions', 'suggest_development', 'build_timeline',
    'detect_contradictions', 'other'
  )),
  related_entity_type text,
  related_entity_id uuid,
  prompt_summary text,
  response_summary text,
  tokens_used integer,
  latency_ms integer,
  -- The assistant is advisory. This flag must always be false in the pilot.
  influenced_decision boolean not null default false,
  disclaimer_shown boolean not null default true,
  created_at timestamptz not null default now()
);

comment on table public.ai_interactions is
  'Audit trail for the Mediation Assistant. The assistant never decides: it explains, summarises and prepares.';

create index ai_interactions_by_user on public.ai_interactions (user_id, created_at desc);

create trigger ai_interactions_append_only
  before update or delete on public.ai_interactions
  for each row execute function app.forbid_mutation();

-- The assistant must never be recorded as having made a decision.
create or replace function app.guard_ai_non_binding()
returns trigger
language plpgsql
as $$
begin
  if new.influenced_decision then
    raise exception 'O assistente é não vinculativo: não pode ser registado como autor de uma decisão'
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

create trigger ai_interactions_non_binding
  before insert on public.ai_interactions
  for each row execute function app.guard_ai_non_binding();

create or replace function public.log_ai_interaction(
  p_organisation_id uuid,
  p_purpose text,
  p_provider text default 'none',
  p_model text default null,
  p_prompt_summary text default null,
  p_response_summary text default null,
  p_related_entity_type text default null,
  p_related_entity_id uuid default null,
  p_tokens integer default null,
  p_latency_ms integer default null
)
returns uuid
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  new_id uuid;
begin
  insert into public.ai_interactions (
    organisation_id, user_id, provider, model, purpose, prompt_summary, response_summary,
    related_entity_type, related_entity_id, tokens_used, latency_ms
  )
  values (
    p_organisation_id, app.current_user_id(), coalesce(p_provider, 'none'), p_model, p_purpose,
    p_prompt_summary, p_response_summary, p_related_entity_type, p_related_entity_id,
    p_tokens, p_latency_ms
  )
  returning id into new_id;

  return new_id;
end;
$$;

grant execute on function public.log_ai_interaction(
  uuid, text, text, text, text, text, text, uuid, integer, integer
) to authenticated;

-- ---------------------------------------------------------------------
-- integration_connections: ERP / sensor / external evidence sources
-- ---------------------------------------------------------------------
create table public.integration_connections (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  kind text not null check (kind in ('erp', 'sensor', 'hr', 'storage', 'webhook', 'other')),
  name text not null,
  status text not null default 'inactive' check (status in ('inactive', 'active', 'error')),
  config jsonb not null default '{}'::jsonb,
  -- Secrets are never stored here; this only names the env var / vault key.
  credential_ref text,
  last_sync_at timestamptz,
  last_error text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, name)
);

comment on column public.integration_connections.credential_ref is
  'Name of the secret in the environment or vault. Never the secret itself.';

create trigger integration_connections_touch before update on public.integration_connections
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.pilot_groups enable row level security;
alter table public.pilot_group_members enable row level security;
alter table public.pilot_metrics enable row level security;
alter table public.ai_interactions enable row level security;
alter table public.integration_connections enable row level security;
alter table public.ai_interactions force row level security;

grant select, insert, update, delete on public.pilot_groups to authenticated;
grant select, insert, delete on public.pilot_group_members to authenticated;
grant select, insert on public.pilot_metrics to authenticated;
grant select on public.ai_interactions to authenticated;
grant select, insert, update, delete on public.integration_connections to authenticated;

create policy pilot_groups_select on public.pilot_groups
  for select to authenticated using (app.is_member(organisation_id));
create policy pilot_groups_write on public.pilot_groups
  for all to authenticated
  using (app.is_org_admin(organisation_id))
  with check (app.is_org_admin(organisation_id));

create policy pilot_group_members_select on public.pilot_group_members
  for select to authenticated
  using (user_id = app.current_user_id() or app.is_org_admin(organisation_id));
create policy pilot_group_members_write on public.pilot_group_members
  for all to authenticated
  using (app.is_org_admin(organisation_id))
  with check (app.is_org_admin(organisation_id));

create policy pilot_metrics_select on public.pilot_metrics
  for select to authenticated
  using (app.has_role(organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[]));
create policy pilot_metrics_insert on public.pilot_metrics
  for insert to authenticated with check (app.is_org_admin(organisation_id));

-- A person can always see how AI was used in relation to their own case.
create policy ai_interactions_select on public.ai_interactions
  for select to authenticated
  using (
    user_id = app.current_user_id()
    or (organisation_id is not null
        and app.has_role(organisation_id, array['org_owner', 'auditor']::app.membership_role[]))
  );

create policy integration_connections_select on public.integration_connections
  for select to authenticated using (app.is_org_admin(organisation_id));
create policy integration_connections_write on public.integration_connections
  for all to authenticated
  using (app.is_org_admin(organisation_id))
  with check (app.is_org_admin(organisation_id));
