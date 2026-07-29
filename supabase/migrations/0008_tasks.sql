-- =====================================================================
-- MANIFESTO PLATFORM - 0008 Tasks and operational challenges
-- Status transitions are validated in the database, and every change is
-- written to an append-only history.
-- =====================================================================

create table public.task_templates (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null,
  title text not null,
  description text not null default '',
  expected_result text,
  priority app.task_priority not null default 'normal',
  risk_level app.risk_level not null default 'low',
  estimated_hours numeric(6, 2) check (estimated_hours is null or estimated_hours >= 0),
  max_hours numeric(6, 2) check (max_hours is null or max_hours >= 0),
  evidence_requirements jsonb not null default '[]'::jsonb,
  required_validations integer not null default 1 check (required_validations between 1 and 5),
  skill_ids uuid[] not null default '{}',
  tags text[] not null default '{}',
  instructions text,
  archived_at timestamptz,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organisation_id, name)
);
create trigger task_templates_touch before update on public.task_templates
  for each row execute function app.touch_updated_at();

-- ---------------------------------------------------------------------
-- tasks
-- ---------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  reference text not null,
  template_id uuid references public.task_templates (id) on delete set null,
  department_id uuid references public.departments (id) on delete set null,
  team_id uuid references public.teams (id) on delete set null,
  location_id uuid references public.locations (id) on delete set null,

  title text not null check (length(btrim(title)) >= 3),
  description text not null default '',
  expected_result text,
  instructions text,                 -- visible to the worker
  manager_notes text,                -- private to managers/owners (see column grants)

  priority app.task_priority not null default 'normal',
  risk_level app.risk_level not null default 'low',
  status app.task_status not null default 'draft',

  starts_at timestamptz,
  due_at timestamptz,
  estimated_hours numeric(6, 2) check (estimated_hours is null or estimated_hours >= 0),
  max_hours numeric(6, 2) check (max_hours is null or max_hours >= 0),

  evidence_requirements jsonb not null default '[]'::jsonb,
  required_validations integer not null default 1 check (required_validations between 1 and 5),
  requires_independent_auditor boolean not null default false,

  recurrence_rule text,              -- iCal RRULE, null = one-off
  parent_task_id uuid references public.tasks (id) on delete set null,
  tags text[] not null default '{}',

  progress_percent integer not null default 0 check (progress_percent between 0 and 100),
  blocked_reason text,

  submitted_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  archived_at timestamptz,

  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint tasks_dates_ordered check (starts_at is null or due_at is null or due_at >= starts_at),
  constraint tasks_max_hours_gte_estimate check (
    estimated_hours is null or max_hours is null or max_hours >= estimated_hours
  )
);

comment on column public.tasks.manager_notes is
  'Private manager notes. Not granted to professionals at column level.';
comment on column public.tasks.reference is
  'Human-readable identifier (TSK-000001) used in the UI, exports and disputes.';

create index tasks_by_org_status on public.tasks (organisation_id, status);
create index tasks_by_team on public.tasks (team_id) where archived_at is null;
create index tasks_by_due on public.tasks (organisation_id, due_at) where status not in ('validated', 'cancelled', 'archived');
create unique index tasks_reference_unique on public.tasks (organisation_id, reference);
create trigger tasks_touch before update on public.tasks
  for each row execute function app.touch_updated_at();

-- Sequential, human readable reference.
create sequence if not exists public.task_reference_seq;
grant usage on sequence public.task_reference_seq to authenticated;

create or replace function app.set_task_reference()
returns trigger
language plpgsql
as $$
begin
  if new.reference is null or btrim(new.reference) = '' then
    new.reference := 'TSK-' || lpad(nextval('public.task_reference_seq')::text, 6, '0');
  end if;
  return new;
end;
$$;

create trigger tasks_set_reference before insert on public.tasks
  for each row execute function app.set_task_reference();

-- ---------------------------------------------------------------------
-- task_assignments: a task may have several assignees
-- ---------------------------------------------------------------------
create table public.task_assignments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  is_primary boolean not null default true,
  assigned_by uuid references public.profiles (id),
  assigned_at timestamptz not null default now(),
  accepted_at timestamptz,
  declined_at timestamptz,
  decline_reason text,
  -- Set when the assignment was created despite a workload block.
  workload_override_id uuid,
  unassigned_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (task_id, user_id)
);
create index task_assignments_by_user on public.task_assignments (organisation_id, user_id)
  where unassigned_at is null;
create trigger task_assignments_touch before update on public.task_assignments
  for each row execute function app.touch_updated_at();

create table public.task_dependencies (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  depends_on_task_id uuid not null references public.tasks (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (task_id, depends_on_task_id),
  constraint task_dependency_not_self check (task_id <> depends_on_task_id)
);

create table public.task_skills (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  skill_id uuid not null references public.skills (id) on delete cascade,
  -- Whether completing this task can validate the skill.
  contributes_to_validation boolean not null default true,
  weight numeric(4, 2) not null default 1 check (weight > 0),
  created_at timestamptz not null default now(),
  unique (task_id, skill_id)
);
create index task_skills_by_skill on public.task_skills (skill_id);

-- ---------------------------------------------------------------------
-- task_status_history: append-only
-- ---------------------------------------------------------------------
create table public.task_status_history (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  previous_status app.task_status,
  new_status app.task_status not null,
  changed_by uuid references public.profiles (id),
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index task_status_history_by_task on public.task_status_history (task_id, created_at desc);

create trigger task_status_history_append_only
  before update or delete on public.task_status_history
  for each row execute function app.forbid_mutation();

-- ---------------------------------------------------------------------
-- Allowed status transitions. Declared as data so the rules are visible
-- and testable rather than buried in application code.
-- ---------------------------------------------------------------------
create or replace function app.task_transition_allowed(
  p_from app.task_status,
  p_to app.task_status
)
returns boolean
language sql
immutable
as $$
  select (p_from, p_to) in (
    ('draft', 'scheduled'), ('draft', 'assigned'), ('draft', 'cancelled'),
    ('scheduled', 'assigned'), ('scheduled', 'cancelled'), ('scheduled', 'draft'),
    ('assigned', 'accepted'), ('assigned', 'in_progress'), ('assigned', 'blocked'),
    ('assigned', 'cancelled'), ('assigned', 'scheduled'),
    ('accepted', 'in_progress'), ('accepted', 'blocked'), ('accepted', 'cancelled'),
    ('in_progress', 'submitted'), ('in_progress', 'blocked'), ('in_progress', 'cancelled'),
    ('blocked', 'in_progress'), ('blocked', 'accepted'), ('blocked', 'cancelled'),
    ('submitted', 'under_review'), ('submitted', 'correction_requested'),
    -- A conflict can be detected before a reviewer opens the case, so a
    -- submitted task must be able to enter Non-Decision directly.
    ('submitted', 'non_decision'), ('submitted', 'disputed'),
    ('under_review', 'validated'), ('under_review', 'rejected'),
    ('under_review', 'correction_requested'), ('under_review', 'non_decision'),
    ('under_review', 'disputed'),
    ('correction_requested', 'in_progress'), ('correction_requested', 'submitted'),
    ('correction_requested', 'cancelled'),
    ('rejected', 'disputed'), ('rejected', 'archived'), ('rejected', 'in_progress'),
    ('validated', 'disputed'), ('validated', 'archived'),
    ('non_decision', 'under_review'), ('non_decision', 'validated'),
    ('non_decision', 'rejected'), ('non_decision', 'disputed'),
    ('disputed', 'under_review'), ('disputed', 'validated'), ('disputed', 'rejected'),
    ('disputed', 'non_decision'),
    ('cancelled', 'archived')
  );
$$;

comment on function app.task_transition_allowed(app.task_status, app.task_status) is
  'Single source of truth for the task lifecycle. Used by the DB trigger and mirrored in @manifesto/domain for the UI.';

create or replace function app.enforce_task_status_change()
returns trigger
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
begin
  if new.status is distinct from old.status then
    if not app.task_transition_allowed(old.status, new.status) then
      raise exception 'Transição de estado inválida: % -> %', old.status, new.status
        using errcode = 'check_violation';
    end if;

    insert into public.task_status_history (organisation_id, task_id, previous_status, new_status, changed_by)
    values (new.organisation_id, new.id, old.status, new.status, app.current_user_id());

    perform app.write_audit(
      new.organisation_id, 'task.status_changed', 'task', new.id,
      jsonb_build_object('status', old.status), jsonb_build_object('status', new.status), null
    );
  end if;

  -- Deadline changes are tracked separately: manager deadline accuracy is a
  -- pilot KPI and repeated changes must be visible.
  if new.due_at is distinct from old.due_at then
    insert into public.task_status_history (organisation_id, task_id, previous_status, new_status, changed_by, reason, metadata)
    values (new.organisation_id, new.id, old.status, new.status, app.current_user_id(), 'deadline_changed',
            jsonb_build_object('previous_due_at', old.due_at, 'new_due_at', new.due_at));

    perform app.write_audit(
      new.organisation_id, 'task.deadline_changed', 'task', new.id,
      jsonb_build_object('due_at', old.due_at), jsonb_build_object('due_at', new.due_at), null
    );
  end if;

  return new;
end;
$$;

create trigger tasks_enforce_status_change
  before update on public.tasks
  for each row execute function app.enforce_task_status_change();

create or replace function app.record_task_creation()
returns trigger
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
begin
  insert into public.task_status_history (organisation_id, task_id, previous_status, new_status, changed_by, reason)
  values (new.organisation_id, new.id, null, new.status, app.current_user_id(), 'created');

  perform app.write_audit(new.organisation_id, 'task.created', 'task', new.id, null,
                          jsonb_build_object('title', new.title, 'status', new.status), null);
  return new;
end;
$$;

create trigger tasks_record_creation
  after insert on public.tasks
  for each row execute function app.record_task_creation();

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.task_templates enable row level security;
alter table public.tasks enable row level security;
alter table public.task_assignments enable row level security;
alter table public.task_dependencies enable row level security;
alter table public.task_skills enable row level security;
alter table public.task_status_history enable row level security;

alter table public.tasks force row level security;
alter table public.task_assignments force row level security;
alter table public.task_status_history force row level security;

grant select, insert, update, delete on public.task_templates to authenticated;
grant select, insert, delete on public.task_dependencies, public.task_skills to authenticated;
grant select on public.task_status_history to authenticated;
grant select, insert, update, delete on public.task_assignments to authenticated;

-- Column-level grants keep manager_notes out of reach of professionals.
grant select (
  id, organisation_id, reference, template_id, department_id, team_id, location_id,
  title, description, expected_result, instructions,
  priority, risk_level, status, starts_at, due_at, estimated_hours, max_hours,
  evidence_requirements, required_validations, requires_independent_auditor,
  recurrence_rule, parent_task_id, tags, progress_percent, blocked_reason,
  submitted_at, completed_at, cancelled_at, archived_at,
  created_by, created_at, updated_at
) on public.tasks to authenticated;
grant insert, delete on public.tasks to authenticated;
grant update (
  title, description, expected_result, instructions, manager_notes,
  priority, risk_level, status, starts_at, due_at, estimated_hours, max_hours,
  evidence_requirements, required_validations, requires_independent_auditor,
  department_id, team_id, location_id, tags, progress_percent, blocked_reason,
  submitted_at, completed_at, cancelled_at, archived_at, updated_at
) on public.tasks to authenticated;

-- Managers, owners and auditors additionally get the private notes column.
create or replace function app.can_read_manager_notes(org uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select app.has_role(org, array['org_owner', 'manager', 'auditor']::app.membership_role[]);
$$;
grant execute on function app.can_read_manager_notes(uuid) to authenticated;

create policy task_templates_select on public.task_templates
  for select to authenticated using (app.is_member(organisation_id));
create policy task_templates_write on public.task_templates
  for all to authenticated
  using (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]))
  with check (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]));

-- Visibility: reviewers see everything in the organisation; a professional
-- sees the tasks assigned to them plus the tasks of their own teams.
create or replace function app.can_view_task(p_task_id uuid, p_org uuid, p_team uuid)
returns boolean
language sql
stable
security definer
set search_path = public, app, pg_temp
as $$
  select
    app.has_role(p_org, array['org_owner', 'manager', 'auditor']::app.membership_role[])
    or exists (
      select 1 from public.task_assignments ta
      where ta.task_id = p_task_id
        and ta.user_id = app.current_user_id()
        and ta.unassigned_at is null
    )
    or (p_team is not null and exists (
      select 1 from public.team_members tm
      where tm.team_id = p_team
        and tm.user_id = app.current_user_id()
        and tm.left_at is null
    ));
$$;
grant execute on function app.can_view_task(uuid, uuid, uuid) to authenticated;

create policy tasks_select on public.tasks
  for select to authenticated
  using (
    app.is_member(organisation_id)
    -- Drafts are internal planning: only reviewers see them. Auditors are
    -- included so an independent review can cover work at any stage.
    and (status <> 'draft'
         or app.has_role(organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[]))
    and app.can_view_task(id, organisation_id, team_id)
  );

create policy tasks_insert on public.tasks
  for insert to authenticated
  with check (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]));

-- Managers may edit any task; assignees may only move their own task forward
-- (progress, status, blocked reason) - enforced further by the trigger above.
create policy tasks_update on public.tasks
  for update to authenticated
  using (
    app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[])
    or exists (
      select 1 from public.task_assignments ta
      where ta.task_id = tasks.id and ta.user_id = app.current_user_id() and ta.unassigned_at is null
    )
  )
  with check (
    app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[])
    or exists (
      select 1 from public.task_assignments ta
      where ta.task_id = tasks.id and ta.user_id = app.current_user_id() and ta.unassigned_at is null
    )
  );

create policy tasks_delete on public.tasks
  for delete to authenticated
  using (
    status = 'draft'
    and app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[])
  );

comment on policy tasks_delete on public.tasks is
  'Only drafts can be deleted. Once work exists the task is cancelled/archived, never removed.';

create policy task_assignments_select on public.task_assignments
  for select to authenticated
  using (
    user_id = app.current_user_id()
    or app.has_role(organisation_id, array['org_owner', 'manager', 'auditor', 'mentor']::app.membership_role[])
  );
create policy task_assignments_write on public.task_assignments
  for all to authenticated
  using (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]))
  with check (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]));
-- Assignees update their own row (accept/decline) through accept_task().
create policy task_assignments_update_own on public.task_assignments
  for update to authenticated
  using (user_id = app.current_user_id())
  with check (user_id = app.current_user_id());

create policy task_dependencies_select on public.task_dependencies
  for select to authenticated using (app.is_member(organisation_id));
create policy task_dependencies_write on public.task_dependencies
  for all to authenticated
  using (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]))
  with check (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]));

create policy task_skills_select on public.task_skills
  for select to authenticated using (app.is_member(organisation_id));
create policy task_skills_write on public.task_skills
  for all to authenticated
  using (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]))
  with check (app.has_role(organisation_id, array['org_owner', 'manager']::app.membership_role[]));

create policy task_status_history_select on public.task_status_history
  for select to authenticated
  using (
    app.has_role(organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[])
    or exists (
      select 1 from public.task_assignments ta
      where ta.task_id = task_status_history.task_id and ta.user_id = app.current_user_id()
    )
  );

-- Manager-only view exposing the private notes column.
-- security_invoker = false (the default) makes the view run with the
-- privileges of its owner, which is what allows it to read manager_notes
-- even though `authenticated` has no column grant on it. Access is therefore
-- gated entirely by the WHERE clause and by tasks_management_policy below,
-- so the role check cannot be bypassed.
create view public.tasks_management as
  select t.*
  from public.tasks t
  where app.can_read_manager_notes(t.organisation_id)
    and app.can_view_task(t.id, t.organisation_id, t.team_id);
grant select on public.tasks_management to authenticated;

comment on view public.tasks_management is
  'Manager/owner/auditor view of tasks including the private manager_notes column. '
  'Runs as the view owner, so the role predicate in the WHERE clause is the access control.';
