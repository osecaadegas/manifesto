-- =====================================================================
-- MANIFESTO PLATFORM - 0007 Skills Atómicas
-- A Skill Atómica is a small, specific, verifiable capability.
-- Skill state always points back to evidence and validation records.
-- =====================================================================

create table public.skill_categories (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid references public.organisations (id) on delete cascade, -- null = global catalogue
  name text not null,
  description text,
  color text default '#64748b',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index skill_categories_unique_global on public.skill_categories (lower(name)) where organisation_id is null;
create unique index skill_categories_unique_org on public.skill_categories (organisation_id, lower(name)) where organisation_id is not null;
create trigger skill_categories_touch before update on public.skill_categories
  for each row execute function app.touch_updated_at();

create table public.skills (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid references public.organisations (id) on delete cascade, -- null when scope = global
  category_id uuid references public.skill_categories (id) on delete set null,
  code text,
  name text not null check (length(btrim(name)) >= 3),
  description text not null default '',
  scope app.skill_scope not null default 'organisation',
  difficulty integer not null default 3 check (difficulty between 1 and 5),
  -- What the professional must provide to demonstrate the skill.
  evidence_requirements jsonb not null default '[]'::jsonb,
  -- How many independent validations / which roles must confirm it.
  required_validations integer not null default 1 check (required_validations between 1 and 5),
  requires_independent_auditor boolean not null default false,
  -- Renewal: null = never expires.
  validity_months integer check (validity_months is null or validity_months between 1 and 240),
  status app.skill_status not null default 'active',
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint skills_scope_matches_org check (
    (scope = 'global' and organisation_id is null)
    or (scope = 'organisation' and organisation_id is not null)
  )
);

comment on table public.skills is
  'Catalogue of Skills Atómicas. Global skills are shared by every tenant; organisation skills are private.';
comment on column public.skills.evidence_requirements is
  'Array of {kind, label, mandatory} describing the evidence needed to demonstrate the skill.';

create index skills_by_org on public.skills (organisation_id) where status = 'active';
create index skills_by_category on public.skills (category_id);
create unique index skills_unique_code on public.skills (organisation_id, lower(code)) where code is not null;
create trigger skills_touch before update on public.skills
  for each row execute function app.touch_updated_at();

-- Prerequisites / related skills (self-referencing graph).
create table public.skill_prerequisites (
  id uuid primary key default gen_random_uuid(),
  skill_id uuid not null references public.skills (id) on delete cascade,
  prerequisite_skill_id uuid not null references public.skills (id) on delete cascade,
  relation text not null default 'prerequisite' check (relation in ('prerequisite', 'related')),
  created_at timestamptz not null default now(),
  unique (skill_id, prerequisite_skill_id, relation),
  constraint skill_prerequisite_not_self check (skill_id <> prerequisite_skill_id)
);

-- ---------------------------------------------------------------------
-- professional_skills: the live state of one skill for one person
-- in one organisation. Never written directly by clients.
-- ---------------------------------------------------------------------
create table public.professional_skills (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  skill_id uuid not null references public.skills (id) on delete cascade,
  status app.professional_skill_status not null default 'not_assessed',
  -- Self-declared skills start unvalidated and are labelled as such.
  is_self_declared boolean not null default false,
  validated_count integer not null default 0 check (validated_count >= 0),
  last_validated_at timestamptz,
  last_validation_id uuid,
  confidence app.confidence_level not null default 'insufficient_evidence',
  expires_at timestamptz,
  disputed_since timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, user_id, skill_id)
);

create index professional_skills_by_user on public.professional_skills (organisation_id, user_id);
create index professional_skills_by_skill on public.professional_skills (skill_id);
create index professional_skills_expiring on public.professional_skills (expires_at)
  where expires_at is not null and status in ('validated', 'advanced');
create trigger professional_skills_touch before update on public.professional_skills
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- skill_history: append-only explanation of every skill state change
-- ---------------------------------------------------------------------
create table public.skill_history (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  professional_skill_id uuid not null references public.professional_skills (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  skill_id uuid not null references public.skills (id) on delete cascade,
  previous_status app.professional_skill_status,
  new_status app.professional_skill_status not null,
  reason text not null,
  -- Traceability: what caused the change.
  task_id uuid,
  validation_id uuid,
  evidence_confidence app.confidence_level,
  decided_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

create index skill_history_by_user on public.skill_history (organisation_id, user_id, created_at desc);
create index skill_history_by_skill on public.skill_history (professional_skill_id, created_at desc);

create trigger skill_history_append_only
  before update or delete on public.skill_history
  for each row execute function app.forbid_mutation();

comment on table public.skill_history is
  'Append-only. A professional must always be able to reconstruct why a skill changed state.';

-- ---------------------------------------------------------------------
-- Expiry: mark validated skills as expired once their validity elapses.
-- Called by a scheduled job; deterministic and safe to run repeatedly.
-- ---------------------------------------------------------------------
create or replace function app.expire_due_skills()
returns integer
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  affected integer := 0;
  row_record record;
begin
  for row_record in
    select ps.* from public.professional_skills ps
    where ps.expires_at is not null
      and ps.expires_at <= now()
      and ps.status in ('validated', 'advanced', 'demonstrated')
  loop
    update public.professional_skills
    set status = 'expired', confidence = 'insufficient_evidence'
    where id = row_record.id;

    insert into public.skill_history (
      organisation_id, professional_skill_id, user_id, skill_id,
      previous_status, new_status, reason
    )
    values (
      row_record.organisation_id, row_record.id, row_record.user_id, row_record.skill_id,
      row_record.status, 'expired',
      'Validade da competência terminou em ' || to_char(row_record.expires_at, 'YYYY-MM-DD')
    );

    affected := affected + 1;
  end loop;

  return affected;
end;
$$;

comment on function app.expire_due_skills() is
  'Expiry is a factual state change, never a penalty: it does not reduce reliability or Tier.';

-- ---------------------------------------------------------------------
-- Self-declared skills: the professional may claim a skill, clearly
-- marked as unvalidated until evidence supports it.
-- ---------------------------------------------------------------------
create or replace function public.declare_skill(
  p_organisation_id uuid,
  p_skill_id uuid,
  p_notes text default null
)
returns public.professional_skills
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  result public.professional_skills;
begin
  if not app.is_member(p_organisation_id) then
    raise exception 'Not a member of this organisation' using errcode = 'insufficient_privilege';
  end if;

  insert into public.professional_skills (
    organisation_id, user_id, skill_id, status, is_self_declared, notes, confidence
  )
  values (p_organisation_id, actor, p_skill_id, 'in_development', true, p_notes, 'insufficient_evidence')
  on conflict (organisation_id, user_id, skill_id) do update
    set notes = coalesce(excluded.notes, public.professional_skills.notes)
  returning * into result;

  insert into public.skill_history (
    organisation_id, professional_skill_id, user_id, skill_id,
    previous_status, new_status, reason, decided_by
  )
  values (
    p_organisation_id, result.id, actor, p_skill_id, 'not_assessed', result.status,
    'Competência autodeclarada pelo profissional (por validar)', actor
  );

  return result;
end;
$$;

grant execute on function public.declare_skill(uuid, uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.skill_categories enable row level security;
alter table public.skills enable row level security;
alter table public.skill_prerequisites enable row level security;
alter table public.professional_skills enable row level security;
alter table public.skill_history enable row level security;

alter table public.skills force row level security;
alter table public.professional_skills force row level security;
alter table public.skill_history force row level security;

grant select on public.skill_categories, public.skills, public.skill_prerequisites to authenticated, anon;
grant insert, update on public.skill_categories, public.skills to authenticated;
grant insert, delete on public.skill_prerequisites to authenticated;
grant select on public.professional_skills, public.skill_history to authenticated;

-- Catalogue: global entries readable by everyone signed in; org entries by members.
create policy skill_categories_select on public.skill_categories
  for select to authenticated
  using (organisation_id is null or app.is_member(organisation_id));
create policy skill_categories_write on public.skill_categories
  for all to authenticated
  using (organisation_id is not null and app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]))
  with check (organisation_id is not null and app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]));

create policy skills_select on public.skills
  for select to authenticated
  using (scope = 'global' or app.is_member(organisation_id));
create policy skills_write on public.skills
  for all to authenticated
  using (organisation_id is not null and app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]))
  with check (organisation_id is not null and app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]));

create policy skill_prerequisites_select on public.skill_prerequisites
  for select to authenticated
  using (exists (
    select 1 from public.skills s
    where s.id = skill_prerequisites.skill_id
      and (s.scope = 'global' or app.is_member(s.organisation_id))
  ));
create policy skill_prerequisites_write on public.skill_prerequisites
  for all to authenticated
  using (exists (
    select 1 from public.skills s
    where s.id = skill_prerequisites.skill_id
      and s.organisation_id is not null
      and app.has_role(s.organisation_id, array['org_owner', 'manager']::app.membership_role[])
  ))
  with check (exists (
    select 1 from public.skills s
    where s.id = skill_prerequisites.skill_id
      and s.organisation_id is not null
      and app.has_role(s.organisation_id, array['org_owner', 'manager']::app.membership_role[])
  ));

-- Professional skills: own skills always visible; reviewers see the team.
-- Writes only through server-side functions (no direct insert/update grant).
create policy professional_skills_select on public.professional_skills
  for select to authenticated
  using (
    user_id = app.current_user_id()
    or app.has_role(organisation_id, array['org_owner', 'manager', 'auditor', 'mentor']::app.membership_role[])
  );

create policy skill_history_select on public.skill_history
  for select to authenticated
  using (
    user_id = app.current_user_id()
    or app.has_role(organisation_id, array['org_owner', 'manager', 'auditor', 'mentor']::app.membership_role[])
  );
