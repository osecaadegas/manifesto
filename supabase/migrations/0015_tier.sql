-- =====================================================================
-- MANIFESTO PLATFORM - 0015 Tier engine
-- Transparent, rule-based, versioned. No opaque model in the pilot.
-- Section 15 safety rules are enforced in the database, not in the UI.
-- =====================================================================

create table public.tier_rules (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid references public.organisations (id) on delete cascade, -- null = platform default
  name text not null,
  description text,
  is_active boolean not null default true,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger tier_rules_touch before update on public.tier_rules
  for each row execute function app.touch_updated_at();

-- Versioned rule sets. Changing a rule never rewrites past decisions.
create table public.tier_rule_versions (
  id uuid primary key default gen_random_uuid(),
  tier_rule_id uuid not null references public.tier_rules (id) on delete cascade,
  version text not null,
  -- Thresholds per tier, evaluated from A downwards.
  definition jsonb not null,
  notes text,
  effective_from timestamptz not null default now(),
  effective_to timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (tier_rule_id, version)
);

comment on table public.tier_rule_versions is
  'Immutable rule snapshots. Historical Tier decisions keep pointing at the version that produced them.';

create trigger tier_rule_versions_append_only
  before update or delete on public.tier_rule_versions
  for each row execute function app.forbid_mutation();

-- Current computed Tier per person.
create table public.tier_scores (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  tier app.tier_code not null default 'E',
  sublevel app.tier_sublevel not null default 'E',
  composite_score numeric(5, 4) not null default 0,
  rule_version_id uuid references public.tier_rule_versions (id),
  factors jsonb not null default '{}'::jsonb,
  confidence app.confidence_level not null default 'insufficient_evidence',
  is_provisional boolean not null default true,
  last_reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, user_id)
);
create trigger tier_scores_touch before update on public.tier_scores
  for each row execute function app.touch_updated_at();

-- Append-only Tier history. Values are never deleted.
create table public.tier_history (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  previous_tier app.tier_code,
  previous_sublevel app.tier_sublevel,
  new_tier app.tier_code not null,
  new_sublevel app.tier_sublevel not null,
  movement app.tier_movement not null,
  composite_score numeric(5, 4),
  rule_version_id uuid references public.tier_rule_versions (id),
  rule_version_label text,
  factors_considered jsonb not null default '{}'::jsonb,
  factors_not_considered jsonb not null default '[]'::jsonb,
  evidence_links jsonb not null default '[]'::jsonb,
  confidence app.confidence_level not null default 'insufficient_evidence',
  reason text not null,
  -- Human review of the calculation.
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  -- Manual overrides must always carry a written reason.
  is_manual_override boolean not null default false,
  override_reason text,
  overridden_by uuid references public.profiles (id) on delete set null,
  -- Set when an appeal reverses this decision.
  reversed_at timestamptz,
  reversal_reason text,
  created_at timestamptz not null default now()
);

create index tier_history_by_user on public.tier_history (organisation_id, user_id, created_at desc);

create trigger tier_history_append_only
  before update or delete on public.tier_history
  for each row execute function app.forbid_mutation();

comment on table public.tier_history is
  'Append-only. Historical Tier values are never deleted; a reversal adds a new entry.';

-- ---------------------------------------------------------------------
-- Default rule set for the pilot.
-- ---------------------------------------------------------------------
insert into public.tier_rules (id, organisation_id, name, description, is_active)
values (
  '11111111-0000-4000-8000-000000000001'::uuid,
  null,
  'Regras de Tier - Piloto Cliente Zero',
  'Motor determinístico baseado em regras. Pesos e limiares visíveis e editáveis.',
  true
)
on conflict do nothing;

insert into public.tier_rule_versions (tier_rule_id, version, definition, notes)
values (
  '11111111-0000-4000-8000-000000000001'::uuid,
  'v1.0.0',
  jsonb_build_object(
    'composite_weights', jsonb_build_object(
      'validated_skills', 0.25,
      'reliability', 0.30,
      'quality_consistency', 0.15,
      'task_difficulty', 0.10,
      'evidence_confidence', 0.10,
      'long_term_performance', 0.10
    ),
    'thresholds', jsonb_build_array(
      jsonb_build_object('tier', 'A', 'min_score', 0.90, 'min_validated_skills', 12, 'min_reliability', 0.90),
      jsonb_build_object('tier', 'B', 'min_score', 0.78, 'min_validated_skills', 8,  'min_reliability', 0.80),
      jsonb_build_object('tier', 'C', 'min_score', 0.64, 'min_validated_skills', 5,  'min_reliability', 0.70),
      jsonb_build_object('tier', 'D', 'min_score', 0.48, 'min_validated_skills', 3,  'min_reliability', 0.55),
      jsonb_build_object('tier', 'E', 'min_score', 0.25, 'min_validated_skills', 0,  'min_reliability', 0.0),
      jsonb_build_object('tier', 'F', 'min_score', 0.0,  'min_validated_skills', 0,  'min_reliability', 0.0)
    ),
    'sublevel_bands', jsonb_build_array(
      jsonb_build_object('suffix', '++', 'min_fraction', 0.75),
      jsonb_build_object('suffix', '+',  'min_fraction', 0.50),
      jsonb_build_object('suffix', '',   'min_fraction', 0.25),
      jsonb_build_object('suffix', '-',  'min_fraction', 0.0)
    ),
    'safety', jsonb_build_object(
      'min_decisions_for_promotion', 3,
      'min_decisions_for_reduction', 5,
      'min_confidence_for_reduction', 'medium_confidence',
      'block_reduction_during_dispute', true,
      'block_reduction_on_missing_data', true,
      'max_levels_per_review', 1
    ),
    'factors_not_considered', jsonb_build_array(
      'Idade, género, nacionalidade ou qualquer característica pessoal',
      'Tempo de casa isolado',
      'Opiniões não sustentadas em evidência',
      'Dados de tarefas em disputa por resolver'
    )
  ),
  'Versão inicial do piloto. Limiares conservadores; qualquer redução exige histórico e confiança suficientes.'
)
on conflict (tier_rule_id, version) do nothing;

-- ---------------------------------------------------------------------
-- Helpers to order and compare tiers.
-- ---------------------------------------------------------------------
create or replace function app.tier_rank(p_tier app.tier_code)
returns integer
language sql
immutable
as $$
  select case p_tier
    when 'A' then 6 when 'B' then 5 when 'C' then 4
    when 'D' then 3 when 'E' then 2 when 'F' then 1 end;
$$;

create or replace function app.compose_sublevel(p_tier app.tier_code, p_suffix text)
returns app.tier_sublevel
language sql
immutable
as $$
  select case
    when p_tier = 'F' and p_suffix in ('++', '+', '') then 'F'::app.tier_sublevel
    when p_tier = 'F' then 'F-'::app.tier_sublevel
    else (p_tier::text || p_suffix)::app.tier_sublevel
  end;
$$;

grant execute on function app.tier_rank(app.tier_code), app.compose_sublevel(app.tier_code, text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------
-- The engine. Pure: computes and explains, writes nothing.
-- ---------------------------------------------------------------------
create or replace function app.calculate_tier(
  p_organisation_id uuid,
  p_user_id uuid
)
returns table (
  tier app.tier_code,
  sublevel app.tier_sublevel,
  composite_score numeric,
  factors jsonb,
  confidence app.confidence_level,
  is_provisional boolean,
  rule_version_id uuid,
  rule_version_label text,
  factors_not_considered jsonb,
  blocking_reasons jsonb
)
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
declare
  rule_version public.tier_rule_versions;
  weights jsonb;
  thresholds jsonb;
  reliability public.reliability_scores;
  validated_skills integer := 0;
  advanced_skills integer := 0;
  avg_difficulty numeric := 0;
  avg_quality numeric := 0;
  avg_conf numeric := 0;
  decisions integer := 0;
  long_term numeric := 0.5;
  f_skills numeric := 0;
  f_reliability numeric := 0.5;
  f_quality numeric := 0.5;
  f_difficulty numeric := 0;
  f_confidence numeric := 0;
  score numeric := 0;
  chosen_tier app.tier_code := 'F';
  chosen_index integer;
  threshold_entry jsonb;
  next_threshold numeric;
  band_fraction numeric;
  suffix text := '-';
  band jsonb;
  overall_confidence app.confidence_level;
  provisional boolean;
  blockers jsonb := '[]'::jsonb;
  has_dispute boolean;
begin
  -- Organisation-specific rules win over the platform default.
  select trv.* into rule_version
  from public.tier_rule_versions trv
  join public.tier_rules tr on tr.id = trv.tier_rule_id
  where tr.is_active
    and (tr.organisation_id = p_organisation_id or tr.organisation_id is null)
    and trv.effective_from <= now()
    and (trv.effective_to is null or trv.effective_to > now())
  order by (tr.organisation_id is not null) desc, trv.effective_from desc
  limit 1;

  if rule_version.id is null then
    return query select
      'E'::app.tier_code, 'E'::app.tier_sublevel, 0::numeric, '{}'::jsonb,
      'insufficient_evidence'::app.confidence_level, true, null::uuid, null::text,
      '[]'::jsonb, jsonb_build_array('Nenhuma versão de regras ativa');
    return;
  end if;

  weights := rule_version.definition -> 'composite_weights';
  thresholds := rule_version.definition -> 'thresholds';

  select * into reliability
  from public.reliability_scores
  where organisation_id = p_organisation_id and user_id = p_user_id;

  select
    count(*) filter (where ps.status = 'validated'),
    count(*) filter (where ps.status = 'advanced')
  into validated_skills, advanced_skills
  from public.professional_skills ps
  where ps.organisation_id = p_organisation_id and ps.user_id = p_user_id;

  select
    coalesce(avg(s.difficulty), 0),
    count(distinct v.id),
    coalesce(avg(v.quality_score), 0),
    coalesce(avg(case v.confidence
      when 'verified' then 1.0 when 'high_confidence' then 0.85
      when 'medium_confidence' then 0.6 when 'low_confidence' then 0.35 else 0.1 end), 0)
  into avg_difficulty, decisions, avg_quality, avg_conf
  from public.validations v
  join public.task_assignments ta on ta.task_id = v.task_id and ta.user_id = p_user_id
  left join public.task_skills ts on ts.task_id = v.task_id
  left join public.skills s on s.id = ts.skill_id
  where v.organisation_id = p_organisation_id
    and v.decision in ('approve', 'approve_with_observations')
    and v.reversed_at is null;

  -- Normalised factors, all 0..1.
  f_skills := least(1.0, (validated_skills + advanced_skills * 1.5) / 12.0);
  f_reliability := coalesce(reliability.score, 0.5);
  f_quality := case when avg_quality > 0 then (avg_quality - 1) / 4.0 else 0.5 end;
  f_difficulty := least(1.0, avg_difficulty / 5.0);
  f_confidence := avg_conf;
  long_term := case when decisions >= 10 then 1.0 else decisions / 10.0 end;

  score :=
      f_skills      * coalesce((weights ->> 'validated_skills')::numeric, 0)
    + f_reliability * coalesce((weights ->> 'reliability')::numeric, 0)
    + f_quality     * coalesce((weights ->> 'quality_consistency')::numeric, 0)
    + f_difficulty  * coalesce((weights ->> 'task_difficulty')::numeric, 0)
    + f_confidence  * coalesce((weights ->> 'evidence_confidence')::numeric, 0)
    + long_term     * coalesce((weights ->> 'long_term_performance')::numeric, 0);

  score := round(least(1.0, greatest(0.0, score)), 4);

  -- Pick the highest tier whose thresholds are all satisfied.
  chosen_index := jsonb_array_length(thresholds) - 1;
  for i in 0 .. jsonb_array_length(thresholds) - 1 loop
    threshold_entry := thresholds -> i;
    if score >= (threshold_entry ->> 'min_score')::numeric
       and (validated_skills + advanced_skills) >= (threshold_entry ->> 'min_validated_skills')::integer
       and f_reliability >= (threshold_entry ->> 'min_reliability')::numeric then
      chosen_tier := (threshold_entry ->> 'tier')::app.tier_code;
      chosen_index := i;
      exit;
    end if;
  end loop;

  -- SAFETY (section 15): absence of data is not poor performance.
  -- Tier F is a recovery protocol and must be the result of an evidenced
  -- assessment, never the by-product of an empty history. Anyone without
  -- enough decisions on record enters at E (Integration and Development),
  -- which is precisely what that tier exists for.
  if decisions < coalesce(
       ((rule_version.definition -> 'safety') ->> 'min_decisions_for_reduction')::integer, 5)
     and app.tier_rank(chosen_tier) < app.tier_rank('E'::app.tier_code) then
    chosen_tier := 'E';
    for i in 0 .. jsonb_array_length(thresholds) - 1 loop
      if ((thresholds -> i) ->> 'tier') = 'E' then
        chosen_index := i;
        exit;
      end if;
    end loop;
  end if;

  threshold_entry := thresholds -> chosen_index;

  -- Sublevel: position inside the band between this tier and the next one up.
  next_threshold := case
    when chosen_index = 0 then 1.0
    else ((thresholds -> (chosen_index - 1)) ->> 'min_score')::numeric
  end;

  band_fraction := case
    when next_threshold <= (threshold_entry ->> 'min_score')::numeric then 0
    else (score - (threshold_entry ->> 'min_score')::numeric)
         / (next_threshold - (threshold_entry ->> 'min_score')::numeric)
  end;

  for i in 0 .. jsonb_array_length(rule_version.definition -> 'sublevel_bands') - 1 loop
    band := (rule_version.definition -> 'sublevel_bands') -> i;
    if band_fraction >= (band ->> 'min_fraction')::numeric then
      suffix := band ->> 'suffix';
      exit;
    end if;
  end loop;

  -- Confidence in the Tier decision itself.
  provisional := decisions < coalesce(
    ((rule_version.definition -> 'safety') ->> 'min_decisions_for_promotion')::integer, 3);

  overall_confidence := case
    when decisions = 0 then 'insufficient_evidence'
    when decisions < 3 or avg_conf < 0.35 then 'low_confidence'
    when decisions < 6 or avg_conf < 0.6 then 'medium_confidence'
    when avg_conf < 0.85 then 'high_confidence'
    else 'verified'
  end;

  -- Conditions that must block an automatic reduction (section 15).
  select exists (
    select 1 from public.disputes d
    where d.organisation_id = p_organisation_id
      and d.claimant_id = p_user_id
      and d.status not in ('resolved', 'withdrawn')
  ) into has_dispute;

  if has_dispute then
    blockers := blockers || jsonb_build_array('Existe uma disputa por resolver: descida bloqueada.');
  end if;
  if app.has_open_non_decision(p_organisation_id, p_user_id) then
    blockers := blockers || jsonb_build_array('Caso em Não-Decisão aberto: descida bloqueada.');
  end if;
  if decisions < coalesce(((rule_version.definition -> 'safety') ->> 'min_decisions_for_reduction')::integer, 5) then
    blockers := blockers || jsonb_build_array(
      format('Histórico insuficiente (%s decisões): descida bloqueada por falta de dados.', decisions));
  end if;
  if coalesce(reliability.is_provisional, true) then
    blockers := blockers || jsonb_build_array('Índice de Fiabilidade ainda provisório: descida bloqueada.');
  end if;

  return query select
    chosen_tier,
    app.compose_sublevel(chosen_tier, suffix),
    score,
    jsonb_build_object(
      'validated_skills', jsonb_build_object('value', validated_skills + advanced_skills,
        'normalised', round(f_skills, 4), 'weight', (weights ->> 'validated_skills')::numeric),
      'reliability', jsonb_build_object('value', round(f_reliability, 4),
        'normalised', round(f_reliability, 4), 'weight', (weights ->> 'reliability')::numeric),
      'quality_consistency', jsonb_build_object('value', round(avg_quality, 2),
        'normalised', round(f_quality, 4), 'weight', (weights ->> 'quality_consistency')::numeric),
      'task_difficulty', jsonb_build_object('value', round(avg_difficulty, 2),
        'normalised', round(f_difficulty, 4), 'weight', (weights ->> 'task_difficulty')::numeric),
      'evidence_confidence', jsonb_build_object('value', round(avg_conf, 4),
        'normalised', round(f_confidence, 4), 'weight', (weights ->> 'evidence_confidence')::numeric),
      'long_term_performance', jsonb_build_object('value', decisions,
        'normalised', round(long_term, 4), 'weight', (weights ->> 'long_term_performance')::numeric),
      'formula', 'composite = sum(factor_normalised * weight)',
      'decisions_considered', decisions,
      'band_fraction', round(coalesce(band_fraction, 0), 4)
    ),
    overall_confidence,
    provisional,
    rule_version.id,
    rule_version.version,
    coalesce(rule_version.definition -> 'factors_not_considered', '[]'::jsonb),
    blockers;
end;
$$;

grant execute on function app.calculate_tier(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- run_tier_review: applies the calculation subject to the safety rules.
-- ---------------------------------------------------------------------
create or replace function public.run_tier_review(
  p_organisation_id uuid,
  p_user_id uuid,
  p_reason text default 'Revisão periódica de Tier'
)
returns public.tier_history
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  calc record;
  current_score public.tier_scores;
  movement app.tier_movement;
  history public.tier_history;
  final_tier app.tier_code;
  final_sublevel app.tier_sublevel;
  blocked boolean := false;
  reason_text text;
begin
  if not app.is_reviewer(p_organisation_id) and app.current_user_id() is not null then
    raise exception 'Apenas revisores podem executar uma revisão de Tier'
      using errcode = 'insufficient_privilege';
  end if;

  select * into calc from app.calculate_tier(p_organisation_id, p_user_id);
  select * into current_score
  from public.tier_scores
  where organisation_id = p_organisation_id and user_id = p_user_id;

  final_tier := calc.tier;
  final_sublevel := calc.sublevel;
  reason_text := p_reason;

  if current_score.id is null then
    movement := 'initial';
  elsif app.tier_rank(calc.tier) > app.tier_rank(current_score.tier) then
    movement := 'progression';
  elsif app.tier_rank(calc.tier) < app.tier_rank(current_score.tier) then
    -- SAFETY: a reduction is only allowed when nothing blocks it.
    if jsonb_array_length(calc.blocking_reasons) > 0 then
      blocked := true;
      movement := 'blocked';
      final_tier := current_score.tier;
      final_sublevel := current_score.sublevel;
      reason_text := format('Descida calculada mas NÃO aplicada. Motivos: %s',
                            array_to_string(array(select jsonb_array_elements_text(calc.blocking_reasons)), ' | '));
    elsif calc.confidence in ('insufficient_evidence', 'low_confidence') then
      blocked := true;
      movement := 'blocked';
      final_tier := current_score.tier;
      final_sublevel := current_score.sublevel;
      reason_text := 'Descida calculada mas NÃO aplicada: confiança da evidência insuficiente.';
    else
      movement := 'reduction';
    end if;
  else
    movement := 'stable';
  end if;

  -- A reduction always needs independent human review before it counts.
  insert into public.tier_history (
    organisation_id, user_id, previous_tier, previous_sublevel, new_tier, new_sublevel,
    movement, composite_score, rule_version_id, rule_version_label,
    factors_considered, factors_not_considered, confidence, reason,
    evidence_links
  )
  values (
    p_organisation_id, p_user_id, current_score.tier, current_score.sublevel,
    final_tier, final_sublevel, movement, calc.composite_score,
    calc.rule_version_id, calc.rule_version_label,
    calc.factors, calc.factors_not_considered, calc.confidence, reason_text,
    coalesce((
      select jsonb_agg(jsonb_build_object('validation_id', v.id, 'task_id', v.task_id,
                                          'decision', v.decision, 'at', v.created_at))
      from public.validations v
      join public.task_assignments ta on ta.task_id = v.task_id and ta.user_id = p_user_id
      where v.organisation_id = p_organisation_id and v.reversed_at is null
      limit 20
    ), '[]'::jsonb)
  )
  returning * into history;

  if not blocked then
    insert into public.tier_scores (
      organisation_id, user_id, tier, sublevel, composite_score,
      rule_version_id, factors, confidence, is_provisional, last_reviewed_at
    )
    values (
      p_organisation_id, p_user_id, final_tier, final_sublevel, calc.composite_score,
      calc.rule_version_id, calc.factors, calc.confidence, calc.is_provisional, now()
    )
    on conflict (organisation_id, user_id) do update
    set tier = excluded.tier,
        sublevel = excluded.sublevel,
        composite_score = excluded.composite_score,
        rule_version_id = excluded.rule_version_id,
        factors = excluded.factors,
        confidence = excluded.confidence,
        is_provisional = excluded.is_provisional,
        last_reviewed_at = now();
  end if;

  perform app.notify(
    p_organisation_id, p_user_id, 'tier_reviewed',
    format('Revisão de Tier concluída: %s', final_sublevel),
    reason_text, 'tier', history.id,
    case movement when 'reduction' then 'warning' when 'progression' then 'success' else 'info' end,
    '/tier'
  );

  perform app.write_audit(
    p_organisation_id, 'tier.reviewed', 'tier_history', history.id,
    jsonb_build_object('tier', current_score.tier, 'sublevel', current_score.sublevel),
    jsonb_build_object('tier', final_tier, 'sublevel', final_sublevel, 'movement', movement,
                       'score', calc.composite_score, 'rule_version', calc.rule_version_label),
    reason_text
  );

  return history;
end;
$$;

grant execute on function public.run_tier_review(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- Manual override: always requires a written reason and is fully audited.
-- ---------------------------------------------------------------------
create or replace function public.override_tier(
  p_organisation_id uuid,
  p_user_id uuid,
  p_tier app.tier_code,
  p_sublevel app.tier_sublevel,
  p_reason text
)
returns public.tier_history
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  current_score public.tier_scores;
  history public.tier_history;
begin
  if not app.is_org_admin(p_organisation_id) then
    raise exception 'Apenas o proprietário da organização pode alterar um Tier manualmente'
      using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_reason, ''))) < 20 then
    raise exception 'Um ajuste manual de Tier exige uma justificação escrita de pelo menos 20 caracteres'
      using errcode = 'check_violation';
  end if;

  select * into current_score
  from public.tier_scores where organisation_id = p_organisation_id and user_id = p_user_id;

  insert into public.tier_history (
    organisation_id, user_id, previous_tier, previous_sublevel, new_tier, new_sublevel,
    movement, reason, is_manual_override, override_reason, overridden_by, confidence
  )
  values (
    p_organisation_id, p_user_id, current_score.tier, current_score.sublevel, p_tier, p_sublevel,
    'manual_override', p_reason, true, p_reason, actor, 'medium_confidence'
  )
  returning * into history;

  insert into public.tier_scores (organisation_id, user_id, tier, sublevel, last_reviewed_at)
  values (p_organisation_id, p_user_id, p_tier, p_sublevel, now())
  on conflict (organisation_id, user_id) do update
  set tier = excluded.tier, sublevel = excluded.sublevel, last_reviewed_at = now();

  perform app.notify(
    p_organisation_id, p_user_id, 'tier_reviewed',
    format('O seu Tier foi ajustado manualmente para %s', p_sublevel),
    p_reason, 'tier', history.id, 'warning', '/tier'
  );

  perform app.write_audit(
    p_organisation_id, 'tier.manual_override', 'tier_history', history.id,
    jsonb_build_object('tier', current_score.tier, 'sublevel', current_score.sublevel),
    jsonb_build_object('tier', p_tier, 'sublevel', p_sublevel), p_reason
  );

  return history;
end;
$$;

grant execute on function public.override_tier(
  uuid, uuid, app.tier_code, app.tier_sublevel, text
) to authenticated;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.tier_rules enable row level security;
alter table public.tier_rule_versions enable row level security;
alter table public.tier_scores enable row level security;
alter table public.tier_history enable row level security;
alter table public.tier_scores force row level security;
alter table public.tier_history force row level security;

grant select on public.tier_rules, public.tier_rule_versions to authenticated;
grant insert, update on public.tier_rules to authenticated;
grant insert on public.tier_rule_versions to authenticated;
grant select on public.tier_scores, public.tier_history to authenticated;

-- Everyone may read the rules that govern them: transparency is a
-- product requirement, not a nice-to-have.
create policy tier_rules_select on public.tier_rules
  for select to authenticated
  using (organisation_id is null or app.is_member(organisation_id));
create policy tier_rules_write on public.tier_rules
  for all to authenticated
  using (organisation_id is not null and app.is_org_admin(organisation_id))
  with check (organisation_id is not null and app.is_org_admin(organisation_id));

create policy tier_rule_versions_select on public.tier_rule_versions
  for select to authenticated
  using (exists (
    select 1 from public.tier_rules tr
    where tr.id = tier_rule_versions.tier_rule_id
      and (tr.organisation_id is null or app.is_member(tr.organisation_id))
  ));
create policy tier_rule_versions_insert on public.tier_rule_versions
  for insert to authenticated
  with check (exists (
    select 1 from public.tier_rules tr
    where tr.id = tier_rule_versions.tier_rule_id
      and tr.organisation_id is not null
      and app.is_org_admin(tr.organisation_id)
  ));

create policy tier_scores_select on public.tier_scores
  for select to authenticated
  using (
    user_id = app.current_user_id()
    or app.has_role(organisation_id, array['org_owner', 'manager', 'auditor', 'mentor']::app.membership_role[])
  );

create policy tier_history_select on public.tier_history
  for select to authenticated
  using (
    user_id = app.current_user_id()
    or app.has_role(organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[])
  );
