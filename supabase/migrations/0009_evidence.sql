-- =====================================================================
-- MANIFESTO PLATFORM - 0009 Evidence, submissions and convergence
-- Evidence is never overwritten: a correction always creates a new
-- version and the original stays retrievable.
-- =====================================================================

-- ---------------------------------------------------------------------
-- evidence_sources: reliability of each kind of source, per organisation
-- ---------------------------------------------------------------------
create table public.evidence_sources (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  kind app.evidence_source_kind not null,
  label text not null,
  -- 0..1 - how much weight this kind of source carries by default.
  reliability_index numeric(4, 3) not null default 0.5 check (reliability_index between 0 and 1),
  is_independent boolean not null default false,
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, kind)
);

comment on column public.evidence_sources.is_independent is
  'True when the source does not depend on the professional being evaluated. Used for evidence convergence.';

create trigger evidence_sources_touch before update on public.evidence_sources
  for each row execute function app.touch_updated_at();

-- Pilot default reliability per source kind.
create or replace function app.seed_evidence_sources()
returns trigger
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
begin
  insert into public.evidence_sources (organisation_id, kind, label, reliability_index, is_independent)
  values
    (new.id, 'professional_submission', 'Submissão do profissional', 0.50, false),
    (new.id, 'manager_validation',      'Validação do gestor',       0.75, false),
    (new.id, 'independent_auditor',     'Auditor independente',      0.95, true),
    (new.id, 'system_event',            'Evento do sistema',         0.85, true),
    (new.id, 'erp_integration',         'Integração ERP',            0.90, true),
    (new.id, 'sensor_device',           'Sensor ou dispositivo',     0.88, true),
    (new.id, 'customer_confirmation',   'Confirmação do cliente',    0.80, true),
    (new.id, 'peer_confirmation',       'Confirmação de colega',     0.60, false),
    (new.id, 'public_record',           'Registo público',           0.85, true)
  on conflict (organisation_id, kind) do nothing;
  return new;
end;
$$;

create trigger organisations_seed_evidence_sources
  after insert on public.organisations
  for each row execute function app.seed_evidence_sources();

-- ---------------------------------------------------------------------
-- submissions: one delivery of a task (a task may be submitted more than
-- once when corrections are requested)
-- ---------------------------------------------------------------------
create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  submitted_by uuid not null references public.profiles (id) on delete restrict,
  attempt_number integer not null default 1 check (attempt_number >= 1),
  summary text not null default '',
  hours_spent numeric(6, 2) check (hours_spent is null or hours_spent >= 0),
  self_assessment text,
  -- Computed by app.calculate_evidence_confidence() when the submission is reviewed.
  confidence app.confidence_level not null default 'insufficient_evidence',
  confidence_breakdown jsonb not null default '{}'::jsonb,
  is_current boolean not null default true,
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (task_id, attempt_number)
);

create index submissions_by_task on public.submissions (task_id, attempt_number desc);
create index submissions_by_user on public.submissions (organisation_id, submitted_by);
create trigger submissions_touch before update on public.submissions
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- evidence_items: logical piece of evidence (has one or more versions)
-- ---------------------------------------------------------------------
create table public.evidence_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  submission_id uuid references public.submissions (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete cascade,
  source_kind app.evidence_source_kind not null default 'professional_submission',
  kind app.evidence_kind not null,
  label text not null default '',
  description text,
  current_version integer not null default 1,
  integrity_status app.evidence_integrity_status not null default 'pending',
  -- Restricts who may open the file beyond the normal task audience.
  visibility text not null default 'organisation'
    check (visibility in ('organisation', 'reviewers', 'private')),
  is_locked boolean not null default false,
  uploaded_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint evidence_belongs_somewhere check (submission_id is not null or task_id is not null)
);

comment on column public.evidence_items.is_locked is
  'Set when the evidence supports a recorded decision. Locked evidence can never be deleted.';

create index evidence_items_by_submission on public.evidence_items (submission_id);
create index evidence_items_by_task on public.evidence_items (task_id);
create trigger evidence_items_touch before update on public.evidence_items
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- evidence_versions: immutable. Corrections add versions.
-- ---------------------------------------------------------------------
create table public.evidence_versions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  evidence_item_id uuid not null references public.evidence_items (id) on delete cascade,
  version_number integer not null check (version_number >= 1),
  -- Storage object path in the Supabase bucket, or null for text-only evidence.
  storage_path text,
  content_text text,
  content_json jsonb,
  file_name text,
  mime_type text,
  file_size_bytes bigint check (file_size_bytes is null or file_size_bytes >= 0),
  file_hash text,                        -- sha256 hex, computed client-side and re-checked server-side
  captured_at timestamptz,               -- when the photo/measurement was taken
  metadata jsonb not null default '{}'::jsonb,
  uploaded_by uuid not null references public.profiles (id) on delete restrict,
  replaced_reason text,                  -- why a new version was needed
  created_at timestamptz not null default now(),
  unique (evidence_item_id, version_number),
  constraint evidence_version_has_content check (
    storage_path is not null or content_text is not null or content_json is not null
  )
);

create index evidence_versions_by_item on public.evidence_versions (evidence_item_id, version_number desc);
create index evidence_versions_by_hash on public.evidence_versions (file_hash) where file_hash is not null;

comment on table public.evidence_versions is
  'Immutable. Original evidence is preserved forever; a correction adds a new version.';

create trigger evidence_versions_append_only
  before update or delete on public.evidence_versions
  for each row execute function app.forbid_mutation();

-- Deleting evidence attached to a decision is forbidden.
create or replace function app.protect_locked_evidence()
returns trigger
language plpgsql
as $$
begin
  if old.is_locked then
    raise exception 'Esta evidência sustenta uma decisão registada e não pode ser eliminada'
      using errcode = 'restrict_violation';
  end if;
  return old;
end;
$$;

create trigger evidence_items_protect_locked
  before delete on public.evidence_items
  for each row execute function app.protect_locked_evidence();

-- Keep evidence_items.current_version in step with its versions.
create or replace function app.sync_evidence_version()
returns trigger
language plpgsql
as $$
begin
  update public.evidence_items
  set current_version = new.version_number,
      integrity_status = case
        when new.file_hash is not null then 'verified'::app.evidence_integrity_status
        when new.storage_path is null then 'verified'::app.evidence_integrity_status
        else 'pending'::app.evidence_integrity_status
      end
  where id = new.evidence_item_id
    and current_version <= new.version_number;
  return new;
end;
$$;

create trigger evidence_versions_sync
  after insert on public.evidence_versions
  for each row execute function app.sync_evidence_version();

-- ---------------------------------------------------------------------
-- EVIDENCE CONVERGENCE
-- Confidence is derived from independent sources, their reliability,
-- agreement, completeness, freshness and authenticity.
-- Never presented as certainty; always returns its own breakdown.
-- ---------------------------------------------------------------------
create or replace function app.calculate_evidence_confidence(p_submission_id uuid)
returns table (level app.confidence_level, score numeric, breakdown jsonb)
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
declare
  sub public.submissions;
  task public.tasks;
  settings public.organisation_settings;
  distinct_sources integer := 0;
  independent_sources integer := 0;
  avg_reliability numeric := 0;
  required_count integer := 0;
  provided_count integer := 0;
  completeness numeric := 0;
  freshness numeric := 1;
  authenticity numeric := 0;
  conflicts integer := 0;
  total_items integer := 0;
  hashed_items integer := 0;
  newest_evidence timestamptz;
  result_score numeric := 0;
  result_level app.confidence_level;
begin
  select * into sub from public.submissions where id = p_submission_id;
  if sub.id is null then
    return query select 'insufficient_evidence'::app.confidence_level, 0::numeric,
                        jsonb_build_object('error', 'submission_not_found');
    return;
  end if;

  select * into task from public.tasks where id = sub.task_id;
  select * into settings from public.organisation_settings where organisation_id = sub.organisation_id;

  -- Source diversity and reliability.
  select
    count(distinct ei.source_kind),
    count(distinct ei.source_kind) filter (where es.is_independent),
    coalesce(avg(es.reliability_index), 0),
    count(*)
  into distinct_sources, independent_sources, avg_reliability, total_items
  from public.evidence_items ei
  left join public.evidence_sources es
    on es.organisation_id = ei.organisation_id and es.kind = ei.source_kind
  where ei.submission_id = p_submission_id;

  -- Completeness: mandatory evidence requirements actually provided.
  select count(*) into required_count
  from jsonb_array_elements(coalesce(task.evidence_requirements, '[]'::jsonb)) req
  where coalesce((req ->> 'mandatory')::boolean, true);

  select count(distinct ei.kind) into provided_count
  from public.evidence_items ei
  where ei.submission_id = p_submission_id;

  completeness := case
    when required_count = 0 then case when provided_count > 0 then 1 else 0 end
    else least(1.0, provided_count::numeric / required_count::numeric)
  end;

  -- Freshness: evidence captured long after the deadline loses weight.
  select max(coalesce(ev.captured_at, ev.created_at)) into newest_evidence
  from public.evidence_versions ev
  join public.evidence_items ei on ei.id = ev.evidence_item_id
  where ei.submission_id = p_submission_id;

  if newest_evidence is not null then
    freshness := case
      when newest_evidence <= coalesce(task.due_at, sub.submitted_at) then 1.0
      when newest_evidence <= coalesce(task.due_at, sub.submitted_at) + interval '7 days' then 0.85
      when newest_evidence <= coalesce(task.due_at, sub.submitted_at) + interval '30 days' then 0.6
      else 0.4
    end;
  else
    freshness := 0;
  end if;

  -- Authenticity: proportion of file evidence carrying a verified hash.
  select
    count(*) filter (where ev.file_hash is not null or ev.storage_path is null),
    count(*)
  into hashed_items, total_items
  from public.evidence_versions ev
  join public.evidence_items ei on ei.id = ev.evidence_item_id
  where ei.submission_id = p_submission_id
    and ev.version_number = ei.current_version;

  authenticity := case when total_items = 0 then 0 else hashed_items::numeric / total_items::numeric end;

  -- Conflicts: quarantined/suspect evidence, or explicit disagreement flags.
  select count(*) into conflicts
  from public.evidence_items ei
  where ei.submission_id = p_submission_id
    and ei.integrity_status in ('suspect', 'quarantined', 'missing');

  -- Weighted score. Deliberately simple and inspectable for the pilot.
  result_score :=
      least(1.0, distinct_sources::numeric / 3.0) * 0.20
    + least(1.0, independent_sources::numeric / greatest(1, coalesce(settings.min_independent_sources_high_impact, 2))) * 0.20
    + avg_reliability * 0.25
    + completeness * 0.20
    + freshness * 0.10
    + authenticity * 0.05;

  -- Any conflict caps the result: contradictory evidence must never read as verified.
  if conflicts > 0 then
    result_score := least(result_score, 0.45);
  end if;

  if total_items = 0 then
    result_score := 0;
  end if;

  result_level := case
    when total_items = 0 or completeness = 0 then 'insufficient_evidence'
    when result_score < 0.40 then 'low_confidence'
    when result_score < 0.65 then 'medium_confidence'
    when result_score < 0.85 then 'high_confidence'
    else 'verified'
  end;

  return query select
    result_level,
    round(result_score, 4),
    jsonb_build_object(
      'distinct_sources', distinct_sources,
      'independent_sources', independent_sources,
      'average_source_reliability', round(avg_reliability, 4),
      'completeness', round(completeness, 4),
      'required_evidence_count', required_count,
      'provided_evidence_kinds', provided_count,
      'freshness', round(freshness, 4),
      'authenticity', round(authenticity, 4),
      'conflicts', conflicts,
      'evidence_items', total_items,
      'weights', jsonb_build_object(
        'source_diversity', 0.20, 'independence', 0.20, 'source_reliability', 0.25,
        'completeness', 0.20, 'freshness', 0.10, 'authenticity', 0.05
      ),
      'note', 'Nível de confiança da evidência. Não é uma certeza absoluta.'
    );
end;
$$;

grant execute on function app.calculate_evidence_confidence(uuid) to authenticated, service_role;

-- Refresh the stored confidence on a submission.
create or replace function app.refresh_submission_confidence(p_submission_id uuid)
returns app.confidence_level
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  calc record;
begin
  select * into calc from app.calculate_evidence_confidence(p_submission_id);
  update public.submissions
  set confidence = calc.level,
      confidence_breakdown = calc.breakdown || jsonb_build_object('score', calc.score,
                                                                 'calculated_at', now())
  where id = p_submission_id;
  return calc.level;
end;
$$;

grant execute on function app.refresh_submission_confidence(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.evidence_sources enable row level security;
alter table public.submissions enable row level security;
alter table public.evidence_items enable row level security;
alter table public.evidence_versions enable row level security;

alter table public.submissions force row level security;
alter table public.evidence_items force row level security;
alter table public.evidence_versions force row level security;

grant select on public.evidence_sources to authenticated;
grant insert, update on public.evidence_sources to authenticated;
grant select, insert, update on public.submissions to authenticated;
grant select, insert, update, delete on public.evidence_items to authenticated;
grant select, insert on public.evidence_versions to authenticated;

create policy evidence_sources_select on public.evidence_sources
  for select to authenticated using (app.is_member(organisation_id));
create policy evidence_sources_write on public.evidence_sources
  for all to authenticated
  using (app.is_org_admin(organisation_id))
  with check (app.is_org_admin(organisation_id));

-- A submission is visible to its author, to reviewers, and to whoever can
-- see the underlying task.
create policy submissions_select on public.submissions
  for select to authenticated
  using (
    submitted_by = app.current_user_id()
    or app.has_role(organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[])
    or exists (
      select 1 from public.task_assignments ta
      where ta.task_id = submissions.task_id and ta.user_id = app.current_user_id()
    )
  );

create policy submissions_insert on public.submissions
  for insert to authenticated
  with check (
    submitted_by = app.current_user_id()
    and exists (
      select 1 from public.task_assignments ta
      where ta.task_id = submissions.task_id
        and ta.user_id = app.current_user_id()
        and ta.unassigned_at is null
    )
  );

-- Only reviewers may update a submission (to record confidence); the author
-- corrects work by creating a new attempt, never by editing history.
create policy submissions_update on public.submissions
  for update to authenticated
  using (app.has_role(organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[]))
  with check (app.has_role(organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[]));

create policy evidence_items_select on public.evidence_items
  for select to authenticated
  using (
    uploaded_by = app.current_user_id()
    or (visibility <> 'private'
        and app.has_role(organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[]))
    or (visibility = 'organisation' and exists (
      select 1 from public.task_assignments ta
      where ta.task_id = evidence_items.task_id and ta.user_id = app.current_user_id()
    ))
  );

create policy evidence_items_insert on public.evidence_items
  for insert to authenticated
  with check (uploaded_by = app.current_user_id() and app.is_member(organisation_id));

create policy evidence_items_update on public.evidence_items
  for update to authenticated
  using (
    (uploaded_by = app.current_user_id() and not is_locked)
    or app.has_role(organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[])
  )
  with check (app.is_member(organisation_id));

-- The locked check lives in the trigger, not in the policy: a policy would
-- silently filter the row out (0 rows deleted) whereas the professional must
-- receive an explicit explanation of why the evidence cannot be removed.
create policy evidence_items_delete on public.evidence_items
  for delete to authenticated
  using (uploaded_by = app.current_user_id());

create policy evidence_versions_select on public.evidence_versions
  for select to authenticated
  using (exists (
    select 1 from public.evidence_items ei
    where ei.id = evidence_versions.evidence_item_id
  ));

create policy evidence_versions_insert on public.evidence_versions
  for insert to authenticated
  with check (uploaded_by = app.current_user_id() and app.is_member(organisation_id));
