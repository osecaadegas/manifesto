-- =====================================================================
-- MANIFESTO PLATFORM - 0014 Reliability Index
-- Not a mysterious score: every value carries the factors, the weights,
-- the sample size and the events that produced it.
-- Range 0..1. Never written by a client.
-- =====================================================================

create table public.reliability_scores (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  score numeric(5, 4) not null default 0.5 check (score between 0 and 1),
  -- Each contributing factor, 0..1, with the weight applied.
  factors jsonb not null default '{}'::jsonb,
  weights jsonb not null default '{}'::jsonb,
  sample_size integer not null default 0,
  -- Below this many validated tasks the score is provisional and must be
  -- displayed as such: thin data must never be treated as a verdict.
  is_provisional boolean not null default true,
  calculated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, user_id)
);

comment on column public.reliability_scores.is_provisional is
  'True while there is not enough history. A provisional score cannot justify a Tier reduction.';

create trigger reliability_scores_touch before update on public.reliability_scores
  for each row execute function app.touch_updated_at();

create table public.reliability_events (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  previous_score numeric(5, 4),
  new_score numeric(5, 4) not null,
  difference numeric(6, 4) not null,
  trigger_event text not null,
  calculation_breakdown jsonb not null default '{}'::jsonb,
  supporting_validation_id uuid references public.validations (id) on delete set null,
  rule_version text not null default 'reliability-v1',
  created_at timestamptz not null default now()
);

create index reliability_events_by_user on public.reliability_events (organisation_id, user_id, created_at desc);

create trigger reliability_events_append_only
  before update or delete on public.reliability_events
  for each row execute function app.forbid_mutation();

comment on table public.reliability_events is
  'Append-only history. Every change states the previous value, the new value, the trigger and the full breakdown.';

-- ---------------------------------------------------------------------
-- The calculation. Pure and inspectable: it returns the factors it used
-- and it never writes anything.
-- ---------------------------------------------------------------------
create or replace function app.calculate_reliability(
  p_organisation_id uuid,
  p_user_id uuid
)
returns table (score numeric, factors jsonb, weights jsonb, sample_size integer, is_provisional boolean)
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
declare
  w jsonb;
  stats record;
  f_quality numeric := 0.5;
  f_completion numeric := 0.5;
  f_punctuality numeric := 0.5;
  f_evidence numeric := 0.5;
  f_procedure numeric := 0.5;
  f_long_term numeric := 0.5;
  total numeric;
  n integer;
  provisional boolean;
begin
  select os.reliability_weights into w
  from public.organisation_settings os
  where os.organisation_id = p_organisation_id;

  w := coalesce(w, jsonb_build_object(
    'quality', 0.30, 'completion_consistency', 0.20, 'punctuality', 0.15,
    'evidence_integrity', 0.15, 'procedure_compliance', 0.10, 'long_term_consistency', 0.10));

  -- Gather the evidence base for the calculation in one pass.
  select
    count(*) filter (where v.decision in ('approve', 'approve_with_observations')) as approved,
    count(*) filter (where v.decision = 'reject') as rejected,
    count(*) filter (where v.decision = 'request_correction') as corrections,
    count(*) as total_decisions,
    avg(v.quality_score) filter (where v.quality_score is not null) as avg_quality,
    count(*) filter (where v.was_on_time) as on_time,
    count(*) filter (where v.was_on_time is not null) as timed,
    avg(case v.confidence
          when 'verified' then 1.0
          when 'high_confidence' then 0.85
          when 'medium_confidence' then 0.6
          when 'low_confidence' then 0.35
          else 0.1 end) as avg_confidence
  into stats
  from public.validations v
  join public.task_assignments ta on ta.task_id = v.task_id and ta.user_id = p_user_id
  where v.organisation_id = p_organisation_id
    and v.reversed_at is null
    and (not v.requires_second_reviewer or v.second_reviewed_at is not null);

  n := coalesce(stats.total_decisions, 0);
  provisional := n < 5;

  if n > 0 then
    -- Quality: the reviewers' own 1-5 rating, falling back to approval rate.
    f_quality := case
      when stats.avg_quality is not null then (stats.avg_quality - 1) / 4.0
      else stats.approved::numeric / n
    end;

    -- Completion consistency: share of work that ended up accepted.
    f_completion := stats.approved::numeric / n;

    -- Punctuality: share delivered before the deadline.
    f_punctuality := case
      when coalesce(stats.timed, 0) = 0 then 0.5
      else stats.on_time::numeric / stats.timed
    end;

    -- Evidence integrity: how solid the supporting evidence was.
    f_evidence := coalesce(stats.avg_confidence, 0.5);

    -- Procedure compliance: corrections signal process drift.
    f_procedure := greatest(0, 1 - (coalesce(stats.corrections, 0)::numeric / n));
  end if;

  -- Long-term consistency: compares the last 90 days with the previous history.
  select coalesce(
    case
      when count(*) = 0 then 0.5
      else least(1.0, greatest(0.0,
        count(*) filter (where v.decision in ('approve', 'approve_with_observations'))::numeric
        / greatest(1, count(*))))
    end, 0.5)
  into f_long_term
  from public.validations v
  join public.task_assignments ta on ta.task_id = v.task_id and ta.user_id = p_user_id
  where v.organisation_id = p_organisation_id
    and v.created_at >= now() - interval '90 days'
    and v.reversed_at is null;

  total :=
      f_quality     * coalesce((w ->> 'quality')::numeric, 0)
    + f_completion  * coalesce((w ->> 'completion_consistency')::numeric, 0)
    + f_punctuality * coalesce((w ->> 'punctuality')::numeric, 0)
    + f_evidence    * coalesce((w ->> 'evidence_integrity')::numeric, 0)
    + f_procedure   * coalesce((w ->> 'procedure_compliance')::numeric, 0)
    + f_long_term   * coalesce((w ->> 'long_term_consistency')::numeric, 0);

  -- With no history at all the score stays at the neutral starting point.
  -- Absence of data is never treated as bad performance.
  if n = 0 then
    total := 0.5;
  end if;

  return query select
    round(least(1.0, greatest(0.0, total)), 4),
    jsonb_build_object(
      'quality', round(f_quality, 4),
      'completion_consistency', round(f_completion, 4),
      'punctuality', round(f_punctuality, 4),
      'evidence_integrity', round(f_evidence, 4),
      'procedure_compliance', round(f_procedure, 4),
      'long_term_consistency', round(f_long_term, 4),
      'observations', jsonb_build_object(
        'decisions_considered', n,
        'approved', coalesce(stats.approved, 0),
        'rejected', coalesce(stats.rejected, 0),
        'corrections_requested', coalesce(stats.corrections, 0),
        'delivered_on_time', coalesce(stats.on_time, 0)
      )
    ),
    w,
    n,
    provisional;
end;
$$;

grant execute on function app.calculate_reliability(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Persists a new value and writes the explanatory event.
-- ---------------------------------------------------------------------
create or replace function app.recalculate_reliability(
  p_organisation_id uuid,
  p_user_id uuid,
  p_trigger text,
  p_validation_id uuid default null
)
returns numeric
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  calc record;
  previous numeric;
  current_row public.reliability_scores;
begin
  -- Never move the index while the person is protected by a Non-Decision.
  if app.has_open_non_decision(p_organisation_id, p_user_id) then
    select rs.score into previous
    from public.reliability_scores rs
    where rs.organisation_id = p_organisation_id and rs.user_id = p_user_id;
    return previous;
  end if;

  select * into calc from app.calculate_reliability(p_organisation_id, p_user_id);

  select * into current_row
  from public.reliability_scores
  where organisation_id = p_organisation_id and user_id = p_user_id;

  previous := current_row.score;

  insert into public.reliability_scores (
    organisation_id, user_id, score, factors, weights, sample_size, is_provisional, calculated_at
  )
  values (
    p_organisation_id, p_user_id, calc.score, calc.factors, calc.weights,
    calc.sample_size, calc.is_provisional, now()
  )
  on conflict (organisation_id, user_id) do update
  set score = excluded.score,
      factors = excluded.factors,
      weights = excluded.weights,
      sample_size = excluded.sample_size,
      is_provisional = excluded.is_provisional,
      calculated_at = now();

  if previous is distinct from calc.score then
    insert into public.reliability_events (
      organisation_id, user_id, previous_score, new_score, difference,
      trigger_event, calculation_breakdown, supporting_validation_id
    )
    values (
      p_organisation_id, p_user_id, previous, calc.score,
      calc.score - coalesce(previous, calc.score),
      p_trigger,
      jsonb_build_object(
        'factors', calc.factors,
        'weights', calc.weights,
        'sample_size', calc.sample_size,
        'is_provisional', calc.is_provisional,
        'formula', 'sum(factor_i * weight_i)'
      ),
      p_validation_id
    );

    -- A meaningful drop is always explained to the person affected.
    if previous is not null and calc.score < previous - 0.02 then
      perform app.notify(
        p_organisation_id, p_user_id, 'reliability_changed',
        'Índice de Fiabilidade atualizado',
        format('O seu índice passou de %s para %s. Consulte a explicação detalhada.',
               round(previous * 100), round(calc.score * 100)),
        'reliability', null, 'warning', '/reliability'
      );
    end if;

    perform app.write_audit(
      p_organisation_id, 'reliability.changed', 'reliability_score', p_user_id,
      jsonb_build_object('score', previous),
      jsonb_build_object('score', calc.score, 'factors', calc.factors),
      p_trigger
    );
  end if;

  return calc.score;
end;
$$;

grant execute on function app.recalculate_reliability(uuid, uuid, text, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- RLS - own score always visible; reviewers see their organisation.
-- No client may ever write these tables.
-- ---------------------------------------------------------------------
alter table public.reliability_scores enable row level security;
alter table public.reliability_events enable row level security;
alter table public.reliability_scores force row level security;
alter table public.reliability_events force row level security;

grant select on public.reliability_scores, public.reliability_events to authenticated;

create policy reliability_scores_select on public.reliability_scores
  for select to authenticated
  using (
    user_id = app.current_user_id()
    or app.has_role(organisation_id, array['org_owner', 'manager', 'auditor', 'mentor']::app.membership_role[])
  );

create policy reliability_events_select on public.reliability_events
  for select to authenticated
  using (
    user_id = app.current_user_id()
    or app.has_role(organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[])
  );
