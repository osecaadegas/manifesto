-- =====================================================================
-- MANIFESTO PLATFORM - 0017 Development plans and mentorship
-- Recommendations are advisory. Nothing here is compulsory and nothing
-- here reduces a Tier or a Reliability Index.
-- =====================================================================

create table public.mentor_assignments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  mentor_id uuid not null references public.profiles (id) on delete cascade,
  mentee_id uuid not null references public.profiles (id) on delete cascade,
  focus text,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, mentor_id, mentee_id),
  constraint mentor_is_not_mentee check (mentor_id <> mentee_id)
);
create index mentor_assignments_by_mentor on public.mentor_assignments (mentor_id) where ended_at is null;
create trigger mentor_assignments_touch before update on public.mentor_assignments
  for each row execute function app.touch_updated_at();

create table public.development_plans (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  goal text not null,
  rationale text,
  mentor_id uuid references public.profiles (id) on delete set null,
  status app.development_status not null default 'proposed',
  starts_on date not null default current_date,
  target_date date,
  progress_percent integer not null default 0 check (progress_percent between 0 and 100),
  review_notes text,
  completed_at timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index development_plans_by_user on public.development_plans (organisation_id, user_id);
create trigger development_plans_touch before update on public.development_plans
  for each row execute function app.touch_updated_at();

create table public.development_plan_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  development_plan_id uuid not null references public.development_plans (id) on delete cascade,
  target_skill_id uuid references public.skills (id) on delete set null,
  recommended_task_id uuid references public.tasks (id) on delete set null,
  description text not null,
  required_evidence text,
  is_completed boolean not null default false,
  completed_at timestamptz,
  validated_by uuid references public.profiles (id) on delete set null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger development_plan_items_touch before update on public.development_plan_items
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- Development suggestions. Advisory only: this function reads, it never
-- changes a Tier, a skill or a Reliability Index.
-- ---------------------------------------------------------------------
create or replace function app.suggest_development(
  p_organisation_id uuid,
  p_user_id uuid
)
returns table (
  suggestion_type text,
  skill_id uuid,
  skill_name text,
  detail text,
  priority integer
)
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
begin
  return query
  -- 1. Skills at risk of expiring.
  select
    'expiring_skill'::text,
    s.id,
    s.name,
    format('Validade termina em %s.', to_char(ps.expires_at, 'YYYY-MM-DD')),
    1
  from public.professional_skills ps
  join public.skills s on s.id = ps.skill_id
  where ps.organisation_id = p_organisation_id
    and ps.user_id = p_user_id
    and ps.status in ('validated', 'advanced')
    and ps.expires_at is not null
    and ps.expires_at <= now() + interval '90 days'

  union all
  -- 2. Missing prerequisites for skills already in development.
  select
    'missing_prerequisite'::text,
    pre.id,
    pre.name,
    format('Pré-requisito de "%s".', s.name),
    2
  from public.professional_skills ps
  join public.skills s on s.id = ps.skill_id
  join public.skill_prerequisites sp on sp.skill_id = s.id and sp.relation = 'prerequisite'
  join public.skills pre on pre.id = sp.prerequisite_skill_id
  left join public.professional_skills own
    on own.skill_id = pre.id and own.user_id = p_user_id and own.organisation_id = p_organisation_id
  where ps.organisation_id = p_organisation_id
    and ps.user_id = p_user_id
    and ps.status in ('in_development', 'demonstrated')
    and (own.id is null or own.status not in ('validated', 'advanced'))

  union all
  -- 3. Validation criteria that repeatedly fail for this person.
  select
    'frequent_correction'::text,
    ts.skill_id,
    s.name,
    format('%s pedidos de correção em tarefas com esta competência.', count(*)),
    3
  from public.validations v
  join public.task_assignments ta on ta.task_id = v.task_id and ta.user_id = p_user_id
  join public.task_skills ts on ts.task_id = v.task_id
  join public.skills s on s.id = ts.skill_id
  where v.organisation_id = p_organisation_id
    and v.decision in ('request_correction', 'reject')
    and v.reversed_at is null
    and v.created_at >= now() - interval '180 days'
  group by ts.skill_id, s.name
  having count(*) >= 2

  union all
  -- 4. Skills needed for the next Tier, based on what peers one tier up hold.
  select distinct
    'next_tier_skill'::text,
    s.id,
    s.name,
    'Competência frequente no Tier acima do seu.'::text,
    4
  from public.tier_scores mine
  join public.tier_scores peers
    on peers.organisation_id = mine.organisation_id
   and app.tier_rank(peers.tier) = app.tier_rank(mine.tier) + 1
  join public.professional_skills peer_skills
    on peer_skills.user_id = peers.user_id
   and peer_skills.organisation_id = peers.organisation_id
   and peer_skills.status in ('validated', 'advanced')
  join public.skills s on s.id = peer_skills.skill_id
  left join public.professional_skills own
    on own.skill_id = s.id and own.user_id = p_user_id and own.organisation_id = p_organisation_id
  where mine.organisation_id = p_organisation_id
    and mine.user_id = p_user_id
    and (own.id is null or own.status not in ('validated', 'advanced'))

  order by 5, 3
  limit 25;
end;
$$;

grant execute on function app.suggest_development(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.mentor_assignments enable row level security;
alter table public.development_plans enable row level security;
alter table public.development_plan_items enable row level security;
alter table public.development_plans force row level security;

grant select, insert, update, delete on public.mentor_assignments to authenticated;
grant select, insert, update, delete on public.development_plans to authenticated;
grant select, insert, update, delete on public.development_plan_items to authenticated;

create policy mentor_assignments_select on public.mentor_assignments
  for select to authenticated
  using (
    mentor_id = app.current_user_id()
    or mentee_id = app.current_user_id()
    or app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[])
  );
create policy mentor_assignments_write on public.mentor_assignments
  for all to authenticated
  using (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]))
  with check (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]));

-- A development plan is personal: the worker, their mentor and their
-- managers can see it. Nobody else.
create policy development_plans_select on public.development_plans
  for select to authenticated
  using (
    user_id = app.current_user_id()
    or mentor_id = app.current_user_id()
    or app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[])
  );
create policy development_plans_write on public.development_plans
  for all to authenticated
  using (
    app.has_role(organisation_id, array['org_owner', 'manager', 'mentor']::app.membership_role[])
    or user_id = app.current_user_id()
  )
  with check (
    app.has_role(organisation_id, array['org_owner', 'manager', 'mentor']::app.membership_role[])
    or user_id = app.current_user_id()
  );

create policy development_plan_items_select on public.development_plan_items
  for select to authenticated
  using (exists (
    select 1 from public.development_plans dp
    where dp.id = development_plan_items.development_plan_id
      and (dp.user_id = app.current_user_id()
           or dp.mentor_id = app.current_user_id()
           or app.has_role(dp.organisation_id, array['org_owner', 'manager']::app.membership_role[]))
  ));
create policy development_plan_items_write on public.development_plan_items
  for all to authenticated
  using (exists (
    select 1 from public.development_plans dp
    where dp.id = development_plan_items.development_plan_id
      and (dp.user_id = app.current_user_id()
           or dp.mentor_id = app.current_user_id()
           or app.has_role(dp.organisation_id, array['org_owner', 'manager']::app.membership_role[]))
  ))
  with check (app.is_member(organisation_id));
