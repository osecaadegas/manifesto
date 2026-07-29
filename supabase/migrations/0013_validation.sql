-- =====================================================================
-- MANIFESTO PLATFORM - 0013 Validation workflow & Non-Decision
-- Every decision states who decided, why, on what evidence, with what
-- confidence, and what it may affect. High-impact decisions need a
-- second, independent reviewer.
-- =====================================================================

create table public.validation_requirements (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  -- Which situations demand more scrutiny.
  applies_to text not null check (applies_to in ('task', 'skill', 'tier', 'dispute')),
  risk_level app.risk_level,
  min_reviewers integer not null default 1 check (min_reviewers between 1 and 5),
  requires_independent_auditor boolean not null default false,
  min_confidence app.confidence_level not null default 'medium_confidence',
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, applies_to, risk_level)
);
create trigger validation_requirements_touch before update on public.validation_requirements
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- validations: append-only decision records
-- ---------------------------------------------------------------------
create table public.validations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  submission_id uuid references public.submissions (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete cascade,
  reviewer_id uuid not null references public.profiles (id) on delete restrict,
  reviewer_role app.membership_role not null,
  decision app.validation_decision not null,
  state app.validation_state not null default 'recorded',

  -- Explainability: all four fields are mandatory in spirit; the first is
  -- enforced, the rest are strongly encouraged by the UI.
  explanation text not null check (length(btrim(explanation)) >= 10),
  evidence_considered uuid[] not null default '{}',
  evidence_ignored uuid[] not null default '{}',
  evidence_ignored_reason text,
  confidence app.confidence_level not null default 'medium_confidence',
  confidence_breakdown jsonb not null default '{}'::jsonb,

  -- Declared impact of the decision.
  is_high_impact boolean not null default false,
  impact_on_skills jsonb not null default '[]'::jsonb,
  impact_on_reliability numeric(5, 4),
  impact_on_tier text,

  -- Second review for high-impact decisions.
  requires_second_reviewer boolean not null default false,
  second_reviewer_id uuid references public.profiles (id) on delete set null,
  second_reviewer_decision app.validation_decision,
  second_reviewer_explanation text,
  second_reviewed_at timestamptz,

  -- Set when a dispute reverses the decision.
  reversed_by_validation_id uuid references public.validations (id) on delete set null,
  reversed_at timestamptz,
  reversal_reason text,

  quality_score integer check (quality_score is null or quality_score between 1 and 5),
  was_on_time boolean,
  created_at timestamptz not null default now()
);

comment on table public.validations is
  'Append-only decision log. Corrections are new validations that supersede earlier ones, never edits.';
comment on column public.validations.evidence_ignored is
  'Evidence the reviewer consciously set aside. Requires evidence_ignored_reason - silence is not acceptable.';

create index validations_by_submission on public.validations (submission_id, created_at desc);
create index validations_by_task on public.validations (task_id, created_at desc);
create index validations_by_reviewer on public.validations (organisation_id, reviewer_id, created_at desc);
create index validations_pending_second on public.validations (organisation_id)
  where requires_second_reviewer and second_reviewed_at is null;

-- Only the second-review and reversal columns may ever change.
create or replace function app.protect_validation_immutability()
returns trigger
language plpgsql
as $$
begin
  if new.organisation_id is distinct from old.organisation_id
     or new.submission_id is distinct from old.submission_id
     or new.task_id is distinct from old.task_id
     or new.reviewer_id is distinct from old.reviewer_id
     or new.decision is distinct from old.decision
     or new.explanation is distinct from old.explanation
     or new.evidence_considered is distinct from old.evidence_considered
     or new.confidence is distinct from old.confidence
     or new.created_at is distinct from old.created_at then
    raise exception 'Uma decisão de validação não pode ser alterada. Registe uma nova decisão.'
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$$;

create trigger validations_immutable
  before update on public.validations
  for each row execute function app.protect_validation_immutability();

create trigger validations_no_delete
  before delete on public.validations
  for each row execute function app.forbid_mutation();

create table public.validation_evidence (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  validation_id uuid not null references public.validations (id) on delete cascade,
  evidence_item_id uuid not null references public.evidence_items (id) on delete restrict,
  was_considered boolean not null default true,
  reviewer_note text,
  created_at timestamptz not null default now(),
  unique (validation_id, evidence_item_id)
);

-- ---------------------------------------------------------------------
-- non_decision_cases: the formal "we do not decide yet" state
-- ---------------------------------------------------------------------
create table public.non_decision_cases (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  subject_user_id uuid references public.profiles (id) on delete set null,
  task_id uuid references public.tasks (id) on delete set null,
  submission_id uuid references public.submissions (id) on delete set null,
  validation_id uuid references public.validations (id) on delete set null,
  dispute_id uuid,
  reason app.non_decision_reason not null,
  explanation text not null,
  status app.non_decision_status not null default 'open',
  evidence_requested text,
  assigned_reviewer_id uuid references public.profiles (id) on delete set null,
  opened_by uuid references public.profiles (id) on delete set null,
  resolved_at timestamptz,
  resolution_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.non_decision_cases is
  'While a case is open no Tier change, penalty, reliability reduction or skill invalidation may be applied.';

create index non_decision_open on public.non_decision_cases (organisation_id, status)
  where status <> 'closed';
create index non_decision_by_subject on public.non_decision_cases (subject_user_id, created_at desc);
create trigger non_decision_touch before update on public.non_decision_cases
  for each row execute function app.touch_updated_at();

-- Is a user currently protected by an open Non-Decision case?
create or replace function app.has_open_non_decision(p_organisation_id uuid, p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select exists (
    select 1 from public.non_decision_cases n
    where n.organisation_id = p_organisation_id
      and n.subject_user_id = p_user_id
      and n.status <> 'closed'
  );
$$;
grant execute on function app.has_open_non_decision(uuid, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- Which decisions are high impact (need independent second review).
-- ---------------------------------------------------------------------
create or replace function app.is_high_impact_decision(
  p_decision app.validation_decision,
  p_impact_on_tier text,
  p_impact_on_reliability numeric,
  p_risk_level app.risk_level
)
returns boolean
language sql
immutable
as $$
  -- coalesce every branch: `x in (...)` yields NULL (not false) when x is
  -- NULL, and a NULL here would violate validations.is_high_impact NOT NULL.
  select
    coalesce(p_decision = 'reject', false)
    or coalesce(p_impact_on_tier in ('reduction', 'suspension'), false)
    or coalesce(p_impact_on_reliability, 0) <= -0.05
    or coalesce(p_risk_level in ('high', 'critical'), false);
$$;

comment on function app.is_high_impact_decision(app.validation_decision, text, numeric, app.risk_level) is
  'High impact: Tier reduction, suspension, major reliability loss, fraud classification, or high/critical risk work.';

-- ---------------------------------------------------------------------
-- open_non_decision
-- ---------------------------------------------------------------------
create or replace function public.open_non_decision(
  p_organisation_id uuid,
  p_reason app.non_decision_reason,
  p_explanation text,
  p_subject_user_id uuid default null,
  p_task_id uuid default null,
  p_submission_id uuid default null,
  p_evidence_requested text default null
)
returns public.non_decision_cases
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  result public.non_decision_cases;
  auditor_id uuid;
begin
  if not app.is_reviewer(p_organisation_id) then
    raise exception 'Apenas revisores podem abrir um caso de Não-Decisão' using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_explanation, ''))) < 10 then
    raise exception 'Explique o motivo da Não-Decisão' using errcode = 'check_violation';
  end if;

  -- Prefer an auditor who is not the person opening the case.
  select m.user_id into auditor_id
  from public.organisation_memberships m
  where m.organisation_id = p_organisation_id
    and m.role = 'auditor'
    and m.status = 'active'
    and m.user_id <> actor
  order by m.created_at
  limit 1;

  insert into public.non_decision_cases (
    organisation_id, subject_user_id, task_id, submission_id, reason, explanation,
    evidence_requested, assigned_reviewer_id, opened_by,
    status
  )
  values (
    p_organisation_id, p_subject_user_id, p_task_id, p_submission_id, p_reason, p_explanation,
    p_evidence_requested, auditor_id, actor,
    case when p_evidence_requested is not null
         then 'evidence_requested'::app.non_decision_status
         else 'open'::app.non_decision_status end
  )
  returning * into result;

  if p_task_id is not null then
    update public.tasks set status = 'non_decision'
    where id = p_task_id and app.task_transition_allowed(status, 'non_decision');
  end if;

  if p_subject_user_id is not null then
    perform app.notify(
      p_organisation_id, p_subject_user_id, 'non_decision_opened',
      'Caso em Não-Decisão',
      format('Um caso foi colocado em Não-Decisão: %s. Nenhuma penalização será aplicada enquanto for analisado.',
             p_explanation),
      'non_decision', result.id, 'warning'
    );
  end if;

  if auditor_id is not null then
    perform app.notify(
      p_organisation_id, auditor_id, 'auditor_assigned',
      'Caso de Não-Decisão atribuído',
      'Foi-lhe atribuído um caso de Não-Decisão para revisão independente.',
      'non_decision', result.id, 'warning'
    );
  end if;

  perform app.write_audit(p_organisation_id, 'non_decision.opened', 'non_decision_case', result.id,
                          null, to_jsonb(result), p_explanation);

  return result;
end;
$$;

grant execute on function public.open_non_decision(
  uuid, app.non_decision_reason, text, uuid, uuid, uuid, text
) to authenticated;

-- ---------------------------------------------------------------------
-- review_submission: the core validation entry point.
-- ---------------------------------------------------------------------
create or replace function public.review_submission(
  p_submission_id uuid,
  p_decision app.validation_decision,
  p_explanation text,
  p_quality_score integer default null,
  p_evidence_considered uuid[] default '{}',
  p_evidence_ignored uuid[] default '{}',
  p_evidence_ignored_reason text default null
)
returns public.validations
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  submission public.submissions;
  task public.tasks;
  settings public.organisation_settings;
  reviewer_role app.membership_role;
  confidence_row record;
  validation public.validations;
  high_impact boolean;
  needs_second boolean;
  is_late boolean;
  assignee record;
begin
  select * into submission from public.submissions where id = p_submission_id;
  if submission.id is null then
    raise exception 'Submissão não encontrada' using errcode = 'no_data_found';
  end if;

  select * into task from public.tasks where id = submission.task_id;
  select * into settings from public.organisation_settings where organisation_id = submission.organisation_id;

  if not app.is_reviewer(submission.organisation_id) then
    raise exception 'Apenas gestores, proprietários ou auditores podem validar trabalho'
      using errcode = 'insufficient_privilege';
  end if;

  -- Separation of duties: nobody validates their own work.
  if submission.submitted_by = actor then
    raise exception 'Não pode validar a sua própria submissão' using errcode = 'insufficient_privilege';
  end if;

  if length(btrim(coalesce(p_explanation, ''))) < 10 then
    raise exception 'A decisão exige uma explicação com pelo menos 10 caracteres'
      using errcode = 'check_violation';
  end if;

  -- Ignoring evidence always requires a reason.
  if array_length(p_evidence_ignored, 1) > 0
     and length(btrim(coalesce(p_evidence_ignored_reason, ''))) < 5 then
    raise exception 'Indique porque é que a evidência foi ignorada' using errcode = 'check_violation';
  end if;

  select m.role into reviewer_role
  from public.organisation_memberships m
  where m.organisation_id = submission.organisation_id and m.user_id = actor and m.status = 'active'
  order by array_position(array['auditor', 'org_owner', 'manager']::app.membership_role[], m.role)
  limit 1;

  -- Recompute confidence at decision time.
  select * into confidence_row from app.calculate_evidence_confidence(p_submission_id);

  is_late := task.due_at is not null and submission.submitted_at > task.due_at;

  high_impact := app.is_high_impact_decision(
    p_decision,
    case when p_decision = 'reject' then 'reduction' else null end,
    case when p_decision = 'reject' then -0.06 else null end,
    task.risk_level
  );

  needs_second := high_impact and coalesce(settings.require_second_reviewer_high_impact, true);

  -- Confidence below the organisation threshold must not produce a negative
  -- decision: it becomes a Non-Decision instead.
  if p_decision in ('reject', 'approve')
     and confidence_row.level = 'insufficient_evidence'
     and p_decision = 'reject' then
    perform public.open_non_decision(
      submission.organisation_id, 'insufficient_evidence',
      'Rejeição pedida sem evidência suficiente para sustentar a decisão. Caso encaminhado para revisão humana.',
      submission.submitted_by, task.id, p_submission_id,
      'Evidência adicional que sustente a avaliação.'
    );
    raise exception 'Evidência insuficiente para uma rejeição. O caso foi colocado em Não-Decisão.'
      using errcode = 'check_violation';
  end if;

  insert into public.validations (
    organisation_id, submission_id, task_id, reviewer_id, reviewer_role, decision,
    explanation, evidence_considered, evidence_ignored, evidence_ignored_reason,
    confidence, confidence_breakdown, is_high_impact, requires_second_reviewer,
    quality_score, was_on_time,
    state
  )
  values (
    submission.organisation_id, p_submission_id, task.id, actor, reviewer_role, p_decision,
    btrim(p_explanation), coalesce(p_evidence_considered, '{}'), coalesce(p_evidence_ignored, '{}'),
    p_evidence_ignored_reason,
    confidence_row.level, confidence_row.breakdown, high_impact, needs_second,
    p_quality_score, not coalesce(is_late, false),
    case when needs_second then 'awaiting_second_reviewer'::app.validation_state
         else 'recorded'::app.validation_state end
  )
  returning * into validation;

  -- Lock the evidence that supports the decision: it can never be deleted.
  update public.evidence_items
  set is_locked = true
  where submission_id = p_submission_id;

  insert into public.validation_evidence (organisation_id, validation_id, evidence_item_id, was_considered)
  select submission.organisation_id, validation.id, ei.id,
         ei.id <> all (coalesce(p_evidence_ignored, '{}'))
  from public.evidence_items ei
  where ei.submission_id = p_submission_id
  on conflict do nothing;

  update public.submissions
  set confidence = confidence_row.level,
      confidence_breakdown = confidence_row.breakdown
  where id = p_submission_id;

  -- Move the task, unless a second reviewer still has to confirm.
  if not needs_second then
    perform app.apply_validation_outcome(validation.id);
  else
    update public.tasks set status = 'under_review'
    where id = task.id and app.task_transition_allowed(status, 'under_review');
  end if;

  -- Tell the professionals who own the task.
  for assignee in
    select ta.user_id from public.task_assignments ta
    where ta.task_id = task.id and ta.unassigned_at is null
  loop
    perform app.notify(
      submission.organisation_id, assignee.user_id,
      case p_decision
        when 'request_correction' then 'correction_requested'
        when 'reject' then 'submission_rejected'
        else 'submission_validated'
      end,
      case p_decision
        when 'approve' then 'Trabalho validado'
        when 'approve_with_observations' then 'Trabalho validado com observações'
        when 'request_correction' then 'Correção pedida'
        when 'reject' then 'Trabalho rejeitado'
        else 'Decisão registada'
      end,
      format('Tarefa "%s": %s', task.title, btrim(p_explanation)),
      'task', task.id,
      case p_decision when 'reject' then 'critical' when 'request_correction' then 'warning' else 'success' end
    );
  end loop;

  perform app.write_audit(
    submission.organisation_id, 'validation.recorded', 'validation', validation.id, null,
    jsonb_build_object('decision', p_decision, 'confidence', confidence_row.level,
                       'high_impact', high_impact, 'task_id', task.id),
    btrim(p_explanation)
  );

  return validation;
end;
$$;

grant execute on function public.review_submission(
  uuid, app.validation_decision, text, integer, uuid[], uuid[], text
) to authenticated;

-- ---------------------------------------------------------------------
-- Applies the consequences of a validation once it is final.
-- Separated so the second reviewer path reuses exactly the same logic.
-- ---------------------------------------------------------------------
create or replace function app.apply_validation_outcome(p_validation_id uuid)
returns void
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  validation public.validations;
  task public.tasks;
  submission public.submissions;
  skill_row record;
  assignee record;
  new_status app.task_status;
begin
  select * into validation from public.validations where id = p_validation_id;
  select * into task from public.tasks where id = validation.task_id;
  select * into submission from public.submissions where id = validation.submission_id;

  new_status := case validation.decision
    when 'approve' then 'validated'
    when 'approve_with_observations' then 'validated'
    when 'request_correction' then 'correction_requested'
    when 'reject' then 'rejected'
    when 'escalate_to_auditor' then 'under_review'
    when 'conflict_of_interest' then 'under_review'
    when 'non_decision' then 'non_decision'
    else null
  end;

  if new_status is not null then
    -- submitted -> validated needs the intermediate under_review step.
    if task.status = 'submitted' and new_status in ('validated', 'rejected', 'non_decision') then
      update public.tasks set status = 'under_review' where id = task.id;
    end if;

    update public.tasks
    set status = new_status,
        completed_at = case when new_status = 'validated' then now() else completed_at end
    where id = task.id
      and app.task_transition_allowed(status, new_status);
  end if;

  -- Workflow 2: an approved submission validates the associated skills.
  if validation.decision in ('approve', 'approve_with_observations') then
    for assignee in
      select ta.user_id from public.task_assignments ta
      where ta.task_id = task.id and ta.unassigned_at is null
    loop
      for skill_row in
        select ts.skill_id, s.required_validations, s.validity_months, s.name
        from public.task_skills ts
        join public.skills s on s.id = ts.skill_id
        where ts.task_id = task.id and ts.contributes_to_validation
      loop
        perform app.register_skill_validation(
          validation.organisation_id, assignee.user_id, skill_row.skill_id,
          p_validation_id, task.id, validation.confidence
        );
      end loop;

      -- Reliability is recalculated from the full history, never patched.
      perform app.recalculate_reliability(
        validation.organisation_id, assignee.user_id,
        format('Validação da tarefa %s', task.reference), p_validation_id
      );
    end loop;
  end if;

  if validation.decision = 'reject' then
    for assignee in
      select ta.user_id from public.task_assignments ta
      where ta.task_id = task.id and ta.unassigned_at is null
    loop
      perform app.recalculate_reliability(
        validation.organisation_id, assignee.user_id,
        format('Rejeição da tarefa %s', task.reference), p_validation_id
      );
    end loop;
  end if;
end;
$$;

grant execute on function app.apply_validation_outcome(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- second_review: independent confirmation of a high-impact decision.
-- ---------------------------------------------------------------------
create or replace function public.second_review(
  p_validation_id uuid,
  p_decision app.validation_decision,
  p_explanation text
)
returns public.validations
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  validation public.validations;
  updated public.validations;
begin
  select * into validation from public.validations where id = p_validation_id;
  if validation.id is null then
    raise exception 'Validação não encontrada' using errcode = 'no_data_found';
  end if;
  if not validation.requires_second_reviewer then
    raise exception 'Esta decisão não requer segunda revisão' using errcode = 'check_violation';
  end if;
  if validation.second_reviewed_at is not null then
    raise exception 'Esta decisão já teve segunda revisão' using errcode = 'check_violation';
  end if;

  -- Independence: the second reviewer must be a different person.
  if validation.reviewer_id = actor then
    raise exception 'A segunda revisão tem de ser feita por outra pessoa'
      using errcode = 'insufficient_privilege';
  end if;
  if not app.is_reviewer(validation.organisation_id) then
    raise exception 'Sem permissão para rever' using errcode = 'insufficient_privilege';
  end if;
  if length(btrim(coalesce(p_explanation, ''))) < 10 then
    raise exception 'A segunda revisão exige uma explicação' using errcode = 'check_violation';
  end if;

  update public.validations
  set second_reviewer_id = actor,
      second_reviewer_decision = p_decision,
      second_reviewer_explanation = btrim(p_explanation),
      second_reviewed_at = now(),
      state = 'recorded'
  where id = p_validation_id
  returning * into updated;

  -- The reviewers disagree: nobody is penalised, a human looks at it.
  if p_decision <> validation.decision then
    perform public.open_non_decision(
      validation.organisation_id, 'contradictory_evidence',
      format('Os revisores discordam (%s vs %s). Decisão suspensa até revisão independente.',
             validation.decision, p_decision),
      (select s.submitted_by from public.submissions s where s.id = validation.submission_id),
      validation.task_id, validation.submission_id,
      'Clarificação das divergências entre revisores.'
    );
  else
    perform app.apply_validation_outcome(p_validation_id);
  end if;

  perform app.write_audit(
    validation.organisation_id, 'validation.second_review', 'validation', p_validation_id,
    jsonb_build_object('decision', validation.decision),
    jsonb_build_object('second_decision', p_decision), btrim(p_explanation)
  );

  return updated;
end;
$$;

grant execute on function public.second_review(uuid, app.validation_decision, text) to authenticated;

-- ---------------------------------------------------------------------
-- Skill validation (Workflow 2)
-- ---------------------------------------------------------------------
create or replace function app.register_skill_validation(
  p_organisation_id uuid,
  p_user_id uuid,
  p_skill_id uuid,
  p_validation_id uuid,
  p_task_id uuid,
  p_confidence app.confidence_level
)
returns void
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  skill public.skills;
  existing public.professional_skills;
  new_status app.professional_skill_status;
  new_count integer;
begin
  select * into skill from public.skills where id = p_skill_id;
  if skill.id is null then
    return;
  end if;

  -- A skill is never validated while the person is under Non-Decision.
  if app.has_open_non_decision(p_organisation_id, p_user_id) then
    return;
  end if;

  select * into existing
  from public.professional_skills
  where organisation_id = p_organisation_id and user_id = p_user_id and skill_id = p_skill_id;

  new_count := coalesce(existing.validated_count, 0) + 1;

  new_status := case
    when p_confidence in ('insufficient_evidence', 'low_confidence') then 'demonstrated'
    when new_count >= skill.required_validations + 2 then 'advanced'
    when new_count >= skill.required_validations then 'validated'
    else 'demonstrated'
  end;

  insert into public.professional_skills (
    organisation_id, user_id, skill_id, status, validated_count,
    last_validated_at, last_validation_id, confidence, expires_at, is_self_declared
  )
  values (
    p_organisation_id, p_user_id, p_skill_id, new_status, new_count,
    now(), p_validation_id, p_confidence,
    case when skill.validity_months is not null
         then now() + make_interval(months => skill.validity_months)
         else null end,
    false
  )
  on conflict (organisation_id, user_id, skill_id) do update
  set status = new_status,
      validated_count = new_count,
      last_validated_at = now(),
      last_validation_id = p_validation_id,
      confidence = p_confidence,
      is_self_declared = false,
      expires_at = case when skill.validity_months is not null
                        then now() + make_interval(months => skill.validity_months)
                        else null end
  returning * into existing;

  insert into public.skill_history (
    organisation_id, professional_skill_id, user_id, skill_id,
    previous_status, new_status, reason, task_id, validation_id, evidence_confidence, decided_by
  )
  values (
    p_organisation_id, existing.id, p_user_id, p_skill_id,
    null, new_status,
    format('Validação registada (%s de %s necessárias, confiança: %s)',
           new_count, skill.required_validations, p_confidence),
    p_task_id, p_validation_id, p_confidence, app.current_user_id()
  );

  perform app.notify(
    p_organisation_id, p_user_id, 'skill_validated',
    'Competência atualizada',
    format('A competência "%s" passou ao estado: %s.', skill.name, new_status),
    'skill', p_skill_id, 'success'
  );
end;
$$;

grant execute on function app.register_skill_validation(
  uuid, uuid, uuid, uuid, uuid, app.confidence_level
) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.validation_requirements enable row level security;
alter table public.validations enable row level security;
alter table public.validation_evidence enable row level security;
alter table public.non_decision_cases enable row level security;

alter table public.validations force row level security;
alter table public.non_decision_cases force row level security;

grant select on public.validation_requirements to authenticated;
grant insert, update, delete on public.validation_requirements to authenticated;
grant select on public.validations, public.validation_evidence to authenticated;
grant select, update on public.non_decision_cases to authenticated;

create policy validation_requirements_select on public.validation_requirements
  for select to authenticated using (app.is_member(organisation_id));
create policy validation_requirements_write on public.validation_requirements
  for all to authenticated
  using (app.is_org_admin(organisation_id))
  with check (app.is_org_admin(organisation_id));

-- A professional must always be able to read the decisions about their work.
create policy validations_select on public.validations
  for select to authenticated
  using (
    app.has_role(organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[])
    or reviewer_id = app.current_user_id()
    or exists (
      select 1 from public.submissions s
      where s.id = validations.submission_id and s.submitted_by = app.current_user_id()
    )
    or exists (
      select 1 from public.task_assignments ta
      where ta.task_id = validations.task_id and ta.user_id = app.current_user_id()
    )
  );

create policy validation_evidence_select on public.validation_evidence
  for select to authenticated
  using (exists (select 1 from public.validations v where v.id = validation_evidence.validation_id));

create policy non_decision_select on public.non_decision_cases
  for select to authenticated
  using (
    subject_user_id = app.current_user_id()
    or app.has_role(organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[])
  );

create policy non_decision_update on public.non_decision_cases
  for update to authenticated
  using (app.has_role(organisation_id, array['org_owner', 'auditor']::app.membership_role[]))
  with check (app.has_role(organisation_id, array['org_owner', 'auditor']::app.membership_role[]));
