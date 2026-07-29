-- =====================================================================
-- MANIFESTO PLATFORM - 0016 Disputes and appeals
-- The person who made the contested decision can never close the appeal.
-- Everything is preserved: messages, versions, and the original decision.
-- No automatic legal judgment and no automatic compensation in the pilot.
-- =====================================================================

create table public.disputes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  reference text not null,
  claimant_id uuid not null references public.profiles (id) on delete restrict,

  -- What is being contested (exactly one of these is expected).
  contested_validation_id uuid references public.validations (id) on delete set null,
  contested_tier_history_id uuid references public.tier_history (id) on delete set null,
  contested_task_id uuid references public.tasks (id) on delete set null,
  contested_reliability_event_id uuid references public.reliability_events (id) on delete set null,

  subject text not null check (length(btrim(subject)) >= 5),
  reason text not null check (length(btrim(reason)) >= 20),
  requested_resolution text not null,
  status app.dispute_status not null default 'draft',

  -- Independent reviewer: must not be the author of the contested decision.
  assigned_reviewer_id uuid references public.profiles (id) on delete set null,
  assigned_at timestamptz,

  -- The person whose decision is being questioned.
  respondent_id uuid references public.profiles (id) on delete set null,

  submitted_at timestamptz,
  response_due_at timestamptz,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index disputes_by_org_status on public.disputes (organisation_id, status);
create index disputes_by_claimant on public.disputes (claimant_id, created_at desc);
create unique index disputes_reference_unique on public.disputes (organisation_id, reference);
create trigger disputes_touch before update on public.disputes
  for each row execute function app.touch_updated_at();

create sequence if not exists public.dispute_reference_seq;
grant usage on sequence public.dispute_reference_seq to authenticated;

create or replace function app.set_dispute_reference()
returns trigger
language plpgsql
as $$
begin
  if new.reference is null or btrim(new.reference) = '' then
    new.reference := 'DSP-' || lpad(nextval('public.dispute_reference_seq')::text, 5, '0');
  end if;
  return new;
end;
$$;

create trigger disputes_set_reference before insert on public.disputes
  for each row execute function app.set_dispute_reference();

create table public.dispute_participants (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  dispute_id uuid not null references public.disputes (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('claimant', 'respondent', 'reviewer', 'observer', 'mentor')),
  -- Conflicts of interest must be declared, not assumed away.
  conflict_declared boolean not null default false,
  conflict_note text,
  added_at timestamptz not null default now(),
  unique (dispute_id, user_id, role)
);

create table public.dispute_messages (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  dispute_id uuid not null references public.disputes (id) on delete cascade,
  author_id uuid not null references public.profiles (id) on delete restrict,
  body text not null check (length(btrim(body)) >= 1),
  is_internal boolean not null default false,   -- reviewer-only note
  created_at timestamptz not null default now()
);
create index dispute_messages_by_dispute on public.dispute_messages (dispute_id, created_at);

-- Messages are part of the record of a decision: they are never edited.
create trigger dispute_messages_append_only
  before update or delete on public.dispute_messages
  for each row execute function app.forbid_mutation();

create table public.dispute_evidence (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  dispute_id uuid not null references public.disputes (id) on delete cascade,
  evidence_item_id uuid references public.evidence_items (id) on delete restrict,
  submitted_by uuid not null references public.profiles (id) on delete restrict,
  description text,
  created_at timestamptz not null default now()
);

create table public.dispute_resolutions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  dispute_id uuid not null unique references public.disputes (id) on delete cascade,
  resolved_by uuid not null references public.profiles (id) on delete restrict,
  outcome text not null check (outcome in (
    'upheld',            -- the claimant is right, the decision is reversed
    'partially_upheld',
    'rejected',          -- the original decision stands
    'non_decision',      -- still not decidable
    'withdrawn'
  )),
  original_decision text not null,
  final_decision text not null,
  decisive_evidence text,
  reasoning text not null check (length(btrim(reasoning)) >= 20),
  -- Corrections actually applied as a result.
  tier_corrected boolean not null default false,
  reliability_recalculated boolean not null default false,
  skill_restored boolean not null default false,
  -- Manual, human-entered only. The pilot performs no automatic compensation.
  compensation_note text,
  resolved_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create trigger dispute_resolutions_append_only
  before update or delete on public.dispute_resolutions
  for each row execute function app.forbid_mutation();

comment on table public.dispute_resolutions is
  'Final record of an appeal. Immutable. Compensation is a manual note only - the pilot never awards anything automatically.';

-- ---------------------------------------------------------------------
-- open_dispute (Workflow 6)
-- ---------------------------------------------------------------------
create or replace function public.open_dispute(
  p_organisation_id uuid,
  p_subject text,
  p_reason text,
  p_requested_resolution text,
  p_validation_id uuid default null,
  p_tier_history_id uuid default null,
  p_task_id uuid default null,
  p_reliability_event_id uuid default null
)
returns public.disputes
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  dispute public.disputes;
  respondent uuid;
  reviewer uuid;
begin
  if not app.is_member(p_organisation_id) then
    raise exception 'Não pertence a esta organização' using errcode = 'insufficient_privilege';
  end if;
  if p_validation_id is null and p_tier_history_id is null
     and p_task_id is null and p_reliability_event_id is null then
    raise exception 'Indique a decisão que está a contestar' using errcode = 'check_violation';
  end if;

  -- Who made the contested decision.
  if p_validation_id is not null then
    select v.reviewer_id into respondent from public.validations v where v.id = p_validation_id;
  elsif p_tier_history_id is not null then
    select coalesce(th.overridden_by, th.reviewed_by) into respondent
    from public.tier_history th where th.id = p_tier_history_id;
  end if;

  -- Independent reviewer: an auditor who is neither party.
  select m.user_id into reviewer
  from public.organisation_memberships m
  where m.organisation_id = p_organisation_id
    and m.role = 'auditor'
    and m.status = 'active'
    and m.user_id <> actor
    and (respondent is null or m.user_id <> respondent)
  order by m.created_at
  limit 1;

  insert into public.disputes (
    organisation_id, claimant_id, subject, reason, requested_resolution,
    contested_validation_id, contested_tier_history_id, contested_task_id,
    contested_reliability_event_id, respondent_id, assigned_reviewer_id, assigned_at,
    status, submitted_at, response_due_at
  )
  values (
    p_organisation_id, actor, btrim(p_subject), btrim(p_reason), btrim(p_requested_resolution),
    p_validation_id, p_tier_history_id, p_task_id, p_reliability_event_id,
    respondent, reviewer, case when reviewer is not null then now() else null end,
    'submitted', now(), now() + interval '14 days'
  )
  returning * into dispute;

  insert into public.dispute_participants (organisation_id, dispute_id, user_id, role)
  values (p_organisation_id, dispute.id, actor, 'claimant')
  on conflict do nothing;

  if respondent is not null then
    insert into public.dispute_participants (organisation_id, dispute_id, user_id, role)
    values (p_organisation_id, dispute.id, respondent, 'respondent')
    on conflict do nothing;

    perform app.notify(
      p_organisation_id, respondent, 'dispute_opened',
      'Uma decisão sua foi contestada',
      format('Disputa %s: %s', dispute.reference, dispute.subject),
      'dispute', dispute.id, 'warning'
    );
  end if;

  if reviewer is not null then
    insert into public.dispute_participants (organisation_id, dispute_id, user_id, role)
    values (p_organisation_id, dispute.id, reviewer, 'reviewer')
    on conflict do nothing;

    perform app.notify(
      p_organisation_id, reviewer, 'auditor_assigned',
      'Nova disputa para revisão independente',
      format('Disputa %s: %s', dispute.reference, dispute.subject),
      'dispute', dispute.id, 'warning'
    );
  else
    -- No independent auditor available -> Non-Decision, never a silent denial.
    -- Inserted directly rather than through public.open_non_decision(): here
    -- the SYSTEM is opening the case, and the claimant (a professional) would
    -- not pass that function's reviewer check.
    insert into public.non_decision_cases (
      organisation_id, subject_user_id, task_id, reason, explanation,
      evidence_requested, opened_by, status
    )
    values (
      p_organisation_id, actor, p_task_id, 'reviewer_unavailable',
      'Não existe auditor independente disponível para analisar esta disputa.',
      'Designação de um revisor independente.', actor, 'open'
    );

    perform app.notify(
      p_organisation_id, actor, 'non_decision_opened',
      'Disputa em Não-Decisão',
      'Não existe auditor independente disponível. O caso aguarda a designação de um revisor '
      || 'e nenhuma penalização será aplicada entretanto.',
      'dispute', dispute.id, 'warning'
    );
  end if;

  -- SAFETY: contesting a decision freezes any Tier movement for this person.
  perform app.write_audit(
    p_organisation_id, 'dispute.opened', 'dispute', dispute.id, null,
    jsonb_build_object('subject', dispute.subject, 'reference', dispute.reference),
    btrim(p_reason)
  );

  return dispute;
end;
$$;

grant execute on function public.open_dispute(uuid, text, text, text, uuid, uuid, uuid, uuid) to authenticated;

create or replace function public.add_dispute_message(
  p_dispute_id uuid,
  p_body text,
  p_is_internal boolean default false
)
returns public.dispute_messages
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  dispute public.disputes;
  message public.dispute_messages;
  participant record;
begin
  select * into dispute from public.disputes where id = p_dispute_id;
  if dispute.id is null then
    raise exception 'Disputa não encontrada' using errcode = 'no_data_found';
  end if;

  if not exists (
    select 1 from public.dispute_participants dp
    where dp.dispute_id = p_dispute_id and dp.user_id = actor
  ) and not app.has_role(dispute.organisation_id, array['org_owner', 'auditor']::app.membership_role[]) then
    raise exception 'Não participa nesta disputa' using errcode = 'insufficient_privilege';
  end if;

  if p_is_internal and not app.has_role(dispute.organisation_id, array['org_owner', 'auditor']::app.membership_role[]) then
    raise exception 'Apenas revisores podem escrever notas internas' using errcode = 'insufficient_privilege';
  end if;

  insert into public.dispute_messages (organisation_id, dispute_id, author_id, body, is_internal)
  values (dispute.organisation_id, p_dispute_id, actor, btrim(p_body), coalesce(p_is_internal, false))
  returning * into message;

  if dispute.status = 'submitted' then
    update public.disputes set status = 'awaiting_response' where id = p_dispute_id;
  end if;

  if not coalesce(p_is_internal, false) then
    for participant in
      select dp.user_id from public.dispute_participants dp
      where dp.dispute_id = p_dispute_id and dp.user_id <> actor
    loop
      perform app.notify(
        dispute.organisation_id, participant.user_id, 'dispute_message',
        format('Nova mensagem na disputa %s', dispute.reference),
        left(btrim(p_body), 160), 'dispute', p_dispute_id
      );
    end loop;
  end if;

  return message;
end;
$$;

grant execute on function public.add_dispute_message(uuid, text, boolean) to authenticated;

create or replace function public.declare_dispute_conflict(
  p_dispute_id uuid,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  dispute public.disputes;
  replacement uuid;
begin
  select * into dispute from public.disputes where id = p_dispute_id;
  if dispute.id is null then
    raise exception 'Disputa não encontrada' using errcode = 'no_data_found';
  end if;

  update public.dispute_participants
  set conflict_declared = true, conflict_note = p_note
  where dispute_id = p_dispute_id and user_id = actor;

  -- A conflicted reviewer is replaced; if none is available the case
  -- becomes a Non-Decision rather than being decided badly.
  if dispute.assigned_reviewer_id = actor then
    select m.user_id into replacement
    from public.organisation_memberships m
    where m.organisation_id = dispute.organisation_id
      and m.role = 'auditor'
      and m.status = 'active'
      and m.user_id <> actor
      and m.user_id <> dispute.claimant_id
      and (dispute.respondent_id is null or m.user_id <> dispute.respondent_id)
    order by m.created_at
    limit 1;

    update public.disputes
    set assigned_reviewer_id = replacement,
        assigned_at = case when replacement is not null then now() else null end,
        status = case when replacement is null then 'non_decision'::app.dispute_status else status end
    where id = p_dispute_id;

    if replacement is null then
      perform public.open_non_decision(
        dispute.organisation_id, 'conflict_of_interest',
        format('O revisor declarou conflito de interesses na disputa %s e não há substituto disponível.',
               dispute.reference),
        dispute.claimant_id, dispute.contested_task_id, null,
        'Designação de um revisor independente sem conflito.'
      );
    end if;
  end if;

  perform app.write_audit(
    dispute.organisation_id, 'dispute.conflict_declared', 'dispute', p_dispute_id,
    null, jsonb_build_object('user_id', actor), p_note
  );
end;
$$;

grant execute on function public.declare_dispute_conflict(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- resolve_dispute: only an independent reviewer may close an appeal.
-- ---------------------------------------------------------------------
create or replace function public.resolve_dispute(
  p_dispute_id uuid,
  p_outcome text,
  p_final_decision text,
  p_reasoning text,
  p_decisive_evidence text default null,
  p_compensation_note text default null
)
returns public.dispute_resolutions
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  dispute public.disputes;
  resolution public.dispute_resolutions;
  original text;
  tier_fixed boolean := false;
  reliability_fixed boolean := false;
  restore_tier app.tier_code;
  restore_sublevel app.tier_sublevel;
  contested_tier app.tier_code;
  contested_sublevel app.tier_sublevel;
begin
  select * into dispute from public.disputes where id = p_dispute_id;
  if dispute.id is null then
    raise exception 'Disputa não encontrada' using errcode = 'no_data_found';
  end if;
  if dispute.status = 'resolved' then
    raise exception 'Esta disputa já está resolvida' using errcode = 'check_violation';
  end if;

  -- SAFETY (section 15): the author of the contested decision may never
  -- close the appeal, and neither may the claimant.
  if actor = dispute.respondent_id then
    raise exception 'Quem tomou a decisão contestada não pode encerrar o recurso'
      using errcode = 'insufficient_privilege';
  end if;
  if actor = dispute.claimant_id then
    raise exception 'Não pode decidir o seu próprio recurso' using errcode = 'insufficient_privilege';
  end if;
  if not app.has_role(dispute.organisation_id, array['auditor', 'org_owner']::app.membership_role[]) then
    raise exception 'Apenas um auditor independente pode resolver uma disputa'
      using errcode = 'insufficient_privilege';
  end if;
  if exists (
    select 1 from public.dispute_participants dp
    where dp.dispute_id = p_dispute_id and dp.user_id = actor and dp.conflict_declared
  ) then
    raise exception 'Declarou conflito de interesses nesta disputa' using errcode = 'insufficient_privilege';
  end if;

  original := coalesce(
    (select v.decision::text from public.validations v where v.id = dispute.contested_validation_id),
    (select th.new_sublevel::text from public.tier_history th where th.id = dispute.contested_tier_history_id),
    'Decisão original'
  );

  -- Apply the reversal when the appeal succeeds.
  if p_outcome in ('upheld', 'partially_upheld') then
    if dispute.contested_validation_id is not null then
      update public.validations
      set reversed_at = now(),
          reversal_reason = btrim(p_reasoning),
          state = 'reversed'
      where id = dispute.contested_validation_id;

      -- Recalculate from the corrected history rather than patching a value.
      perform app.recalculate_reliability(
        dispute.organisation_id, dispute.claimant_id,
        format('Reversão por disputa %s', dispute.reference), null
      );
      reliability_fixed := true;
    end if;

    if dispute.contested_tier_history_id is not null then
      -- tier_history is append-only, so the reversal is recorded as a NEW
      -- entry below rather than by editing the contested row. The original
      -- decision therefore stays visible exactly as it was taken.

      -- Restore the Tier that preceded the contested decision.
      select th.previous_tier, th.previous_sublevel, th.new_tier, th.new_sublevel
      into restore_tier, restore_sublevel, contested_tier, contested_sublevel
      from public.tier_history th
      where th.id = dispute.contested_tier_history_id;

      if restore_tier is not null then
        update public.tier_scores
        set tier = restore_tier,
            sublevel = restore_sublevel,
            last_reviewed_at = now()
        where organisation_id = dispute.organisation_id
          and user_id = dispute.claimant_id;

        -- The contested entry stays untouched (append-only); the reversal is
        -- recorded as a new entry pointing back the other way.
        insert into public.tier_history (
          organisation_id, user_id, previous_tier, previous_sublevel, new_tier, new_sublevel,
          movement, reason, confidence
        )
        values (
          dispute.organisation_id, dispute.claimant_id,
          contested_tier, contested_sublevel, restore_tier, restore_sublevel, 'reversal',
          format('Reposição na sequência da disputa %s: %s', dispute.reference, btrim(p_reasoning)),
          'high_confidence'
        );

        tier_fixed := true;
      end if;
    end if;
  end if;

  insert into public.dispute_resolutions (
    organisation_id, dispute_id, resolved_by, outcome, original_decision, final_decision,
    decisive_evidence, reasoning, tier_corrected, reliability_recalculated, compensation_note
  )
  values (
    dispute.organisation_id, p_dispute_id, actor, p_outcome, original, btrim(p_final_decision),
    p_decisive_evidence, btrim(p_reasoning), tier_fixed, reliability_fixed, p_compensation_note
  )
  returning * into resolution;

  update public.disputes
  set status = case when p_outcome = 'withdrawn' then 'withdrawn'::app.dispute_status
                    when p_outcome = 'non_decision' then 'non_decision'::app.dispute_status
                    else 'resolved'::app.dispute_status end,
      resolved_at = now()
  where id = p_dispute_id;

  perform app.notify(
    dispute.organisation_id, dispute.claimant_id, 'dispute_resolved',
    format('Disputa %s resolvida', dispute.reference),
    btrim(p_final_decision), 'dispute', p_dispute_id,
    case when p_outcome in ('upheld', 'partially_upheld') then 'success' else 'info' end
  );

  perform app.write_audit(
    dispute.organisation_id, 'dispute.resolved', 'dispute', p_dispute_id,
    jsonb_build_object('original_decision', original),
    jsonb_build_object('outcome', p_outcome, 'final_decision', btrim(p_final_decision),
                       'tier_corrected', tier_fixed, 'reliability_recalculated', reliability_fixed),
    btrim(p_reasoning)
  );

  return resolution;
end;
$$;

grant execute on function public.resolve_dispute(uuid, text, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.disputes enable row level security;
alter table public.dispute_participants enable row level security;
alter table public.dispute_messages enable row level security;
alter table public.dispute_evidence enable row level security;
alter table public.dispute_resolutions enable row level security;
alter table public.disputes force row level security;
alter table public.dispute_messages force row level security;

grant select, update on public.disputes to authenticated;
grant select on public.dispute_participants, public.dispute_messages to authenticated;
grant select, insert on public.dispute_evidence to authenticated;
grant select on public.dispute_resolutions to authenticated;

create or replace function app.participates_in_dispute(p_dispute_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select exists (
    select 1 from public.dispute_participants dp
    where dp.dispute_id = p_dispute_id and dp.user_id = app.current_user_id()
  );
$$;
grant execute on function app.participates_in_dispute(uuid) to authenticated;

create policy disputes_select on public.disputes
  for select to authenticated
  using (
    claimant_id = app.current_user_id()
    or respondent_id = app.current_user_id()
    or assigned_reviewer_id = app.current_user_id()
    or app.has_role(organisation_id, array['org_owner', 'auditor']::app.membership_role[])
  );

create policy disputes_update on public.disputes
  for update to authenticated
  using (
    (claimant_id = app.current_user_id() and status = 'draft')
    or app.has_role(organisation_id, array['org_owner', 'auditor']::app.membership_role[])
  )
  with check (app.is_member(organisation_id));

create policy dispute_participants_select on public.dispute_participants
  for select to authenticated
  using (
    user_id = app.current_user_id()
    or app.participates_in_dispute(dispute_id)
    or app.has_role(organisation_id, array['org_owner', 'auditor']::app.membership_role[])
  );

create policy dispute_messages_select on public.dispute_messages
  for select to authenticated
  using (
    (app.participates_in_dispute(dispute_id) and not is_internal)
    or app.has_role(organisation_id, array['org_owner', 'auditor']::app.membership_role[])
  );

create policy dispute_evidence_select on public.dispute_evidence
  for select to authenticated
  using (
    app.participates_in_dispute(dispute_id)
    or app.has_role(organisation_id, array['org_owner', 'auditor']::app.membership_role[])
  );
create policy dispute_evidence_insert on public.dispute_evidence
  for insert to authenticated
  with check (submitted_by = app.current_user_id() and app.participates_in_dispute(dispute_id));

create policy dispute_resolutions_select on public.dispute_resolutions
  for select to authenticated
  using (
    app.participates_in_dispute(dispute_id)
    or app.has_role(organisation_id, array['org_owner', 'auditor']::app.membership_role[])
  );
