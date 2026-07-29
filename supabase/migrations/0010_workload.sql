-- =====================================================================
-- MANIFESTO PLATFORM - 0010 Workload & anti-exhaustion
-- Thresholds are organisation settings, not universal legal limits.
-- Exceeding a limit warns, then blocks; a block can only be lifted by an
-- authorised, justified and audited override.
-- =====================================================================

create table public.workload_entries (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete set null,
  entry_date date not null default current_date,
  -- Planned effort from the assignment.
  assigned_hours numeric(6, 2) not null default 0 check (assigned_hours >= 0),
  -- Hours the professional confirmed having worked.
  worked_hours numeric(6, 2) not null default 0 check (worked_hours >= 0),
  overtime_hours numeric(6, 2) not null default 0 check (overtime_hours >= 0),
  night_hours numeric(6, 2) not null default 0 check (night_hours >= 0),
  intensity integer check (intensity is null or intensity between 1 and 5),
  source text not null default 'assignment' check (source in ('assignment', 'time_log', 'import', 'manual')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index workload_entries_by_user_date on public.workload_entries (organisation_id, user_id, entry_date desc);
create index workload_entries_by_task on public.workload_entries (task_id);
create trigger workload_entries_touch before update on public.workload_entries
  for each row execute function app.touch_updated_at();

-- Per-user overrides of the organisation thresholds (e.g. part-time staff).
create table public.workload_limits (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete cascade,
  warning_hours numeric(6, 2) not null,
  critical_hours numeric(6, 2) not null,
  block_hours numeric(6, 2) not null,
  reason text,
  effective_from date not null default current_date,
  effective_to date,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workload_limits_ordered check (warning_hours <= critical_hours and critical_hours <= block_hours)
);
create index workload_limits_by_user on public.workload_limits (organisation_id, user_id);
create trigger workload_limits_touch before update on public.workload_limits
  for each row execute function app.touch_updated_at();

create table public.workload_alerts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  level app.workload_alert_level not null,
  period_start date not null,
  period_end date not null,
  hours_at_alert numeric(6, 2) not null,
  threshold_hours numeric(6, 2) not null,
  message text not null,
  -- Records an assignment that was attempted while over the limit.
  attempted_task_id uuid references public.tasks (id) on delete set null,
  attempted_by uuid references public.profiles (id) on delete set null,
  acknowledged_at timestamptz,
  acknowledged_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index workload_alerts_by_user on public.workload_alerts (organisation_id, user_id, created_at desc);

create table public.workload_overrides (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete set null,
  authorised_by uuid not null references public.profiles (id) on delete restrict,
  justification text not null check (length(btrim(justification)) >= 20),
  hours_at_override numeric(6, 2) not null,
  threshold_hours numeric(6, 2) not null,
  is_emergency boolean not null default false,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.workload_overrides is
  'Emergency override of a workload block. Requires a written justification of at least 20 characters and is always audited.';

create trigger workload_overrides_append_only
  before update or delete on public.workload_overrides
  for each row execute function app.forbid_mutation();

-- ---------------------------------------------------------------------
-- Effective thresholds for a user (personal limits win over org defaults)
-- ---------------------------------------------------------------------
create or replace function app.effective_workload_limits(p_organisation_id uuid, p_user_id uuid)
returns table (warning_hours numeric, critical_hours numeric, block_hours numeric, allow_override boolean)
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select
    coalesce(wl.warning_hours, os.workload_warning_hours),
    coalesce(wl.critical_hours, os.workload_critical_hours),
    coalesce(wl.block_hours, os.workload_block_hours),
    os.allow_workload_override
  from public.organisation_settings os
  left join lateral (
    select * from public.workload_limits w
    where w.organisation_id = p_organisation_id
      and w.user_id = p_user_id
      and w.effective_from <= current_date
      and (w.effective_to is null or w.effective_to >= current_date)
    order by w.effective_from desc
    limit 1
  ) wl on true
  where os.organisation_id = p_organisation_id;
$$;

grant execute on function app.effective_workload_limits(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Current workload snapshot for a user in a given month.
-- Includes cross-organisation hours only when the user consented.
-- ---------------------------------------------------------------------
create or replace function app.workload_snapshot(
  p_organisation_id uuid,
  p_user_id uuid,
  p_reference_date date default current_date
)
returns table (
  period_start date,
  period_end date,
  assigned_hours numeric,
  worked_hours numeric,
  overtime_hours numeric,
  night_hours numeric,
  total_hours numeric,
  cross_org_hours numeric,
  consecutive_workdays integer,
  warning_hours numeric,
  critical_hours numeric,
  block_hours numeric,
  level app.workload_alert_level,
  percent_of_block numeric
)
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
declare
  p_start date := date_trunc('month', p_reference_date)::date;
  p_end date := (date_trunc('month', p_reference_date) + interval '1 month - 1 day')::date;
  limits record;
  totals record;
  cross_hours numeric := 0;
  consents boolean := false;
  streak integer := 0;
  computed_total numeric;
  computed_level app.workload_alert_level;
begin
  select * into limits from app.effective_workload_limits(p_organisation_id, p_user_id);

  select
    coalesce(sum(we.assigned_hours), 0) as assigned,
    coalesce(sum(we.worked_hours), 0) as worked,
    coalesce(sum(we.overtime_hours), 0) as overtime,
    coalesce(sum(we.night_hours), 0) as night
  into totals
  from public.workload_entries we
  where we.organisation_id = p_organisation_id
    and we.user_id = p_user_id
    and we.entry_date between p_start and p_end;

  -- The confirmed hours take precedence; planned hours fill the gap.
  computed_total := greatest(totals.worked, totals.assigned);

  select p.cross_org_workload_consent into consents from public.profiles p where p.id = p_user_id;
  if coalesce(consents, false) then
    select coalesce(sum(greatest(we.worked_hours, we.assigned_hours)), 0) into cross_hours
    from public.workload_entries we
    where we.user_id = p_user_id
      and we.organisation_id <> p_organisation_id
      and we.entry_date between p_start and p_end;
  end if;

  -- Consecutive days worked, counting back from the reference date.
  with days as (
    select distinct we.entry_date
    from public.workload_entries we
    where we.user_id = p_user_id
      and we.entry_date <= p_reference_date
      and (we.worked_hours > 0 or we.assigned_hours > 0)
      and (we.organisation_id = p_organisation_id or coalesce(consents, false))
  )
  select count(*)::integer into streak
  from (
    select d.entry_date, d.entry_date + (row_number() over (order by d.entry_date desc))::integer as grp
    from days d
  ) g
  where g.grp = (
    select d2.entry_date + 1 from days d2 order by d2.entry_date desc limit 1
  );

  computed_total := computed_total + cross_hours;

  computed_level := case
    when computed_total >= limits.block_hours then 'blocking'::app.workload_alert_level
    when computed_total >= limits.critical_hours then 'critical'::app.workload_alert_level
    when computed_total >= limits.warning_hours then 'warning'::app.workload_alert_level
    else 'info'::app.workload_alert_level
  end;

  return query select
    p_start, p_end,
    totals.assigned, totals.worked, totals.overtime, totals.night,
    computed_total, cross_hours, coalesce(streak, 0),
    limits.warning_hours, limits.critical_hours, limits.block_hours,
    computed_level,
    case when limits.block_hours > 0 then round(computed_total / limits.block_hours * 100, 1) else 0 end;
end;
$$;

grant execute on function app.workload_snapshot(uuid, uuid, date) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Gate used before every assignment.
-- ---------------------------------------------------------------------
create or replace function app.check_workload_for_assignment(
  p_organisation_id uuid,
  p_user_id uuid,
  p_additional_hours numeric default 0
)
returns table (
  allowed boolean,
  level app.workload_alert_level,
  current_hours numeric,
  projected_hours numeric,
  threshold_hours numeric,
  message text
)
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
declare
  snap record;
  projected numeric;
  lvl app.workload_alert_level;
begin
  select * into snap from app.workload_snapshot(p_organisation_id, p_user_id);
  projected := snap.total_hours + coalesce(p_additional_hours, 0);

  lvl := case
    when projected >= snap.block_hours then 'blocking'::app.workload_alert_level
    when projected >= snap.critical_hours then 'critical'::app.workload_alert_level
    when projected >= snap.warning_hours then 'warning'::app.workload_alert_level
    else 'info'::app.workload_alert_level
  end;

  return query select
    lvl <> 'blocking',
    lvl,
    snap.total_hours,
    projected,
    case lvl
      when 'blocking' then snap.block_hours
      when 'critical' then snap.critical_hours
      when 'warning' then snap.warning_hours
      else snap.block_hours
    end,
    case lvl
      when 'blocking' then format(
        'Atribuição bloqueada: %s h previstas ultrapassam o limite de %s h/mês definido pela organização.',
        round(projected, 1), round(snap.block_hours, 1))
      when 'critical' then format(
        'Aviso crítico: %s h previstas, acima do limite crítico de %s h/mês.',
        round(projected, 1), round(snap.critical_hours, 1))
      when 'warning' then format(
        'Aviso: %s h previstas, acima do limite de aviso de %s h/mês.',
        round(projected, 1), round(snap.warning_hours, 1))
      else format('Carga dentro dos limites (%s h previstas).', round(projected, 1))
    end;
end;
$$;

grant execute on function app.check_workload_for_assignment(uuid, uuid, numeric) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.workload_entries enable row level security;
alter table public.workload_limits enable row level security;
alter table public.workload_alerts enable row level security;
alter table public.workload_overrides enable row level security;

alter table public.workload_entries force row level security;
alter table public.workload_overrides force row level security;

grant select, insert, update on public.workload_entries to authenticated;
grant select, insert, update, delete on public.workload_limits to authenticated;
grant select, update on public.workload_alerts to authenticated;
grant select on public.workload_overrides to authenticated;

create policy workload_entries_select on public.workload_entries
  for select to authenticated
  using (
    user_id = app.current_user_id()
    or app.has_role(organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[])
  );
create policy workload_entries_insert on public.workload_entries
  for insert to authenticated
  with check (
    (user_id = app.current_user_id() and app.is_member(organisation_id))
    or app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[])
  );
create policy workload_entries_update on public.workload_entries
  for update to authenticated
  using (
    (user_id = app.current_user_id() and source in ('time_log', 'manual'))
    or app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[])
  )
  with check (app.is_member(organisation_id));

create policy workload_limits_select on public.workload_limits
  for select to authenticated
  using (
    user_id = app.current_user_id()
    or app.has_role(organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[])
  );
create policy workload_limits_write on public.workload_limits
  for all to authenticated
  using (app.is_org_admin(organisation_id))
  with check (app.is_org_admin(organisation_id));

create policy workload_alerts_select on public.workload_alerts
  for select to authenticated
  using (
    user_id = app.current_user_id()
    or app.has_role(organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[])
  );
create policy workload_alerts_update on public.workload_alerts
  for update to authenticated
  using (user_id = app.current_user_id() or app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]))
  with check (user_id = app.current_user_id() or app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]));

create policy workload_overrides_select on public.workload_overrides
  for select to authenticated
  using (
    user_id = app.current_user_id()
    or app.has_role(organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[])
  );
