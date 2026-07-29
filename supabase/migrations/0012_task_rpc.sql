-- =====================================================================
-- MANIFESTO PLATFORM - 0012 Task lifecycle RPC
-- Workflow 1 (task execution) and Workflow 5 (workload protection).
-- All privileged transitions run here, server-side and audited.
-- =====================================================================

-- ---------------------------------------------------------------------
-- assign_task: the single entry point for putting work on someone.
-- Enforces the workload gate; a block can only be passed with an
-- explicit, justified override.
-- ---------------------------------------------------------------------
create or replace function public.assign_task(
  p_task_id uuid,
  p_user_id uuid,
  p_is_primary boolean default true,
  p_override_justification text default null,
  p_is_emergency boolean default false
)
returns table (
  assignment_id uuid,
  workload_level app.workload_alert_level,
  workload_message text,
  override_id uuid
)
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  task public.tasks;
  actor uuid := app.current_user_id();
  check_result record;
  limits record;
  new_assignment public.task_assignments;
  new_override_id uuid;
  target_is_member boolean;
begin
  select * into task from public.tasks where id = p_task_id;
  if task.id is null then
    raise exception 'Tarefa não encontrada' using errcode = 'no_data_found';
  end if;

  if not app.has_role(task.organisation_id, array['org_owner', 'manager']::app.membership_role[]) then
    raise exception 'Apenas gestores podem atribuir tarefas' using errcode = 'insufficient_privilege';
  end if;

  select exists (
    select 1 from public.organisation_memberships m
    where m.organisation_id = task.organisation_id and m.user_id = p_user_id and m.status = 'active'
  ) into target_is_member;
  if not target_is_member then
    raise exception 'A pessoa indicada não pertence a esta organização' using errcode = 'insufficient_privilege';
  end if;

  -- Workload gate.
  select * into check_result
  from app.check_workload_for_assignment(task.organisation_id, p_user_id, coalesce(task.estimated_hours, 0));

  select * into limits from app.effective_workload_limits(task.organisation_id, p_user_id);

  if not check_result.allowed then
    -- Always record the attempt, even when it is refused.
    insert into public.workload_alerts (
      organisation_id, user_id, level, period_start, period_end,
      hours_at_alert, threshold_hours, message, attempted_task_id, attempted_by
    )
    values (
      task.organisation_id, p_user_id, 'blocking',
      date_trunc('month', current_date)::date,
      (date_trunc('month', current_date) + interval '1 month - 1 day')::date,
      check_result.projected_hours, check_result.threshold_hours,
      check_result.message, p_task_id, actor
    );

    perform app.write_audit(
      task.organisation_id, 'workload.assignment_blocked', 'task', p_task_id,
      null,
      jsonb_build_object('user_id', p_user_id, 'projected_hours', check_result.projected_hours,
                         'threshold', check_result.threshold_hours),
      check_result.message
    );

    -- IMPORTANT: we must not RAISE here. Raising would roll back the
    -- workload_alert and the audit entry written above, and the refused
    -- attempt must stay on record. The refusal is returned instead, with a
    -- null assignment_id; the service layer turns it into a typed error.
    if p_override_justification is null then
      return query select
        null::uuid,
        'blocking'::app.workload_alert_level,
        check_result.message,
        null::uuid;
      return;
    end if;

    if not limits.allow_override then
      raise exception 'Esta organização não permite exceções ao limite de carga de trabalho'
        using errcode = 'insufficient_privilege';
    end if;

    if length(btrim(p_override_justification)) < 20 then
      raise exception 'A justificação da exceção deve ter pelo menos 20 caracteres'
        using errcode = 'check_violation';
    end if;

    insert into public.workload_overrides (
      organisation_id, user_id, task_id, authorised_by, justification,
      hours_at_override, threshold_hours, is_emergency
    )
    values (
      task.organisation_id, p_user_id, p_task_id, actor, btrim(p_override_justification),
      check_result.projected_hours, check_result.threshold_hours, coalesce(p_is_emergency, false)
    )
    returning id into new_override_id;

    perform app.write_audit(
      task.organisation_id, 'workload.override_authorised', 'workload_override', new_override_id,
      null,
      jsonb_build_object('user_id', p_user_id, 'task_id', p_task_id,
                         'projected_hours', check_result.projected_hours),
      btrim(p_override_justification)
    );
  elsif check_result.level in ('warning', 'critical') then
    insert into public.workload_alerts (
      organisation_id, user_id, level, period_start, period_end,
      hours_at_alert, threshold_hours, message, attempted_task_id, attempted_by
    )
    values (
      task.organisation_id, p_user_id, check_result.level,
      date_trunc('month', current_date)::date,
      (date_trunc('month', current_date) + interval '1 month - 1 day')::date,
      check_result.projected_hours, check_result.threshold_hours,
      check_result.message, p_task_id, actor
    );
  end if;

  insert into public.task_assignments (
    organisation_id, task_id, user_id, is_primary, assigned_by, workload_override_id
  )
  values (task.organisation_id, p_task_id, p_user_id, coalesce(p_is_primary, true), actor, new_override_id)
  on conflict (task_id, user_id) do update
    set unassigned_at = null,
        is_primary = excluded.is_primary,
        assigned_by = excluded.assigned_by,
        assigned_at = now()
  returning * into new_assignment;

  -- Planned effort feeds the workload ledger straight away.
  if coalesce(task.estimated_hours, 0) > 0 then
    insert into public.workload_entries (
      organisation_id, user_id, task_id, entry_date, assigned_hours, source
    )
    values (
      task.organisation_id, p_user_id, p_task_id,
      coalesce(task.starts_at::date, current_date), task.estimated_hours, 'assignment'
    );
  end if;

  if task.status in ('draft', 'scheduled') then
    update public.tasks set status = 'assigned' where id = p_task_id;
  end if;

  perform app.notify(
    task.organisation_id, p_user_id, 'task_assigned',
    'Nova tarefa atribuída',
    format('Foi-lhe atribuída a tarefa "%s".', task.title),
    'task', p_task_id
  );

  perform app.write_audit(
    task.organisation_id, 'task.assigned', 'task', p_task_id, null,
    jsonb_build_object('user_id', p_user_id, 'assignment_id', new_assignment.id), null
  );

  return query select new_assignment.id, check_result.level, check_result.message, new_override_id;
end;
$$;

grant execute on function public.assign_task(uuid, uuid, boolean, text, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- accept_task / decline
-- ---------------------------------------------------------------------
create or replace function public.accept_task(p_task_id uuid)
returns public.task_assignments
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  assignment public.task_assignments;
  task public.tasks;
begin
  select * into task from public.tasks where id = p_task_id;
  if task.id is null then
    raise exception 'Tarefa não encontrada' using errcode = 'no_data_found';
  end if;

  update public.task_assignments
  set accepted_at = coalesce(accepted_at, now()), declined_at = null
  where task_id = p_task_id and user_id = actor and unassigned_at is null
  returning * into assignment;

  if assignment.id is null then
    raise exception 'Não tem esta tarefa atribuída' using errcode = 'insufficient_privilege';
  end if;

  if task.status = 'assigned' then
    update public.tasks set status = 'accepted' where id = p_task_id;
  end if;

  perform app.write_audit(task.organisation_id, 'task.accepted', 'task', p_task_id, null,
                          jsonb_build_object('user_id', actor), null);
  return assignment;
end;
$$;

grant execute on function public.accept_task(uuid) to authenticated;

create or replace function public.update_task_progress(
  p_task_id uuid,
  p_progress integer,
  p_blocked_reason text default null
)
returns public.tasks
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  task public.tasks;
  updated public.tasks;
begin
  select * into task from public.tasks where id = p_task_id;
  if task.id is null then
    raise exception 'Tarefa não encontrada' using errcode = 'no_data_found';
  end if;

  if not exists (
    select 1 from public.task_assignments ta
    where ta.task_id = p_task_id and ta.user_id = actor and ta.unassigned_at is null
  ) and not app.has_role(task.organisation_id, array['org_owner', 'manager']::app.membership_role[]) then
    raise exception 'Não tem esta tarefa atribuída' using errcode = 'insufficient_privilege';
  end if;

  update public.tasks
  set progress_percent = greatest(0, least(100, p_progress)),
      blocked_reason = p_blocked_reason,
      status = case
        when p_blocked_reason is not null and status in ('assigned', 'accepted', 'in_progress') then 'blocked'::app.task_status
        when p_blocked_reason is null and status in ('assigned', 'accepted') then 'in_progress'::app.task_status
        when p_blocked_reason is null and status = 'blocked' then 'in_progress'::app.task_status
        else status
      end
  where id = p_task_id
  returning * into updated;

  return updated;
end;
$$;

grant execute on function public.update_task_progress(uuid, integer, text) to authenticated;

-- ---------------------------------------------------------------------
-- submit_task: creates a submission attempt and moves the task forward.
-- Evidence is attached separately (before or after) and the confidence is
-- recomputed here.
-- ---------------------------------------------------------------------
create or replace function public.submit_task(
  p_task_id uuid,
  p_summary text default '',
  p_hours_spent numeric default null,
  p_self_assessment text default null
)
returns public.submissions
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  task public.tasks;
  next_attempt integer;
  submission public.submissions;
  manager_row record;
begin
  select * into task from public.tasks where id = p_task_id;
  if task.id is null then
    raise exception 'Tarefa não encontrada' using errcode = 'no_data_found';
  end if;

  if not exists (
    select 1 from public.task_assignments ta
    where ta.task_id = p_task_id and ta.user_id = actor and ta.unassigned_at is null
  ) then
    raise exception 'Não tem esta tarefa atribuída' using errcode = 'insufficient_privilege';
  end if;

  if task.status not in ('assigned', 'accepted', 'in_progress', 'blocked', 'correction_requested') then
    raise exception 'Não é possível submeter uma tarefa no estado %', task.status
      using errcode = 'check_violation';
  end if;

  select coalesce(max(attempt_number), 0) + 1 into next_attempt
  from public.submissions where task_id = p_task_id;

  update public.submissions set is_current = false where task_id = p_task_id;

  insert into public.submissions (
    organisation_id, task_id, submitted_by, attempt_number, summary, hours_spent, self_assessment
  )
  values (task.organisation_id, p_task_id, actor, next_attempt,
          coalesce(p_summary, ''), p_hours_spent, p_self_assessment)
  returning * into submission;

  -- Attach any evidence already uploaded for this task but not yet linked.
  update public.evidence_items
  set submission_id = submission.id
  where task_id = p_task_id and submission_id is null and uploaded_by = actor;

  perform app.refresh_submission_confidence(submission.id);

  -- Confirmed effort replaces the planned estimate in the workload ledger.
  if p_hours_spent is not null and p_hours_spent > 0 then
    insert into public.workload_entries (
      organisation_id, user_id, task_id, entry_date, worked_hours, source
    )
    values (task.organisation_id, actor, p_task_id, current_date, p_hours_spent, 'time_log');
  end if;

  -- The lifecycle only allows in_progress -> submitted. Any other legal
  -- starting state passes through in_progress first, so the status history
  -- records what actually happened instead of hiding a jump.
  if task.status in ('assigned', 'accepted', 'blocked', 'correction_requested') then
    update public.tasks set status = 'in_progress' where id = p_task_id;
  end if;

  update public.tasks
  set status = 'submitted', submitted_at = now(), progress_percent = 100
  where id = p_task_id;

  -- Notify the reviewers.
  for manager_row in
    select distinct m.user_id
    from public.organisation_memberships m
    where m.organisation_id = task.organisation_id
      and m.role in ('manager', 'org_owner')
      and m.status = 'active'
  loop
    perform app.notify(
      task.organisation_id, manager_row.user_id, 'submission_received',
      'Nova submissão para revisão',
      format('A tarefa "%s" foi submetida e aguarda validação.', task.title),
      'task', p_task_id
    );
  end loop;

  perform app.write_audit(task.organisation_id, 'submission.created', 'submission', submission.id,
                          null, jsonb_build_object('task_id', p_task_id, 'attempt', next_attempt), null);

  select * into submission from public.submissions where id = submission.id;
  return submission;
end;
$$;

grant execute on function public.submit_task(uuid, text, numeric, text) to authenticated;

-- ---------------------------------------------------------------------
-- add_evidence: records a new evidence item, or a new version of one.
-- ---------------------------------------------------------------------
create or replace function public.add_evidence(
  p_task_id uuid,
  p_kind app.evidence_kind,
  p_label text,
  p_content_text text default null,
  p_content_json jsonb default null,
  p_storage_path text default null,
  p_file_name text default null,
  p_mime_type text default null,
  p_file_size_bytes bigint default null,
  p_file_hash text default null,
  p_captured_at timestamptz default null,
  p_evidence_item_id uuid default null,
  p_replaced_reason text default null,
  p_source_kind app.evidence_source_kind default 'professional_submission'
)
returns public.evidence_items
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
  task public.tasks;
  item public.evidence_items;
  next_version integer;
  current_submission uuid;
begin
  select * into task from public.tasks where id = p_task_id;
  if task.id is null then
    raise exception 'Tarefa não encontrada' using errcode = 'no_data_found';
  end if;

  if not app.is_member(task.organisation_id) then
    raise exception 'Sem acesso a esta organização' using errcode = 'insufficient_privilege';
  end if;

  -- Only assignees and reviewers may attach evidence.
  if not exists (
    select 1 from public.task_assignments ta
    where ta.task_id = p_task_id and ta.user_id = actor and ta.unassigned_at is null
  ) and not app.is_reviewer(task.organisation_id) then
    raise exception 'Apenas quem tem a tarefa atribuída ou os revisores podem anexar evidências'
      using errcode = 'insufficient_privilege';
  end if;

  if p_file_size_bytes is not null and p_file_size_bytes > 52428800 then
    raise exception 'O ficheiro excede o limite de 50 MB' using errcode = 'check_violation';
  end if;

  select id into current_submission
  from public.submissions
  where task_id = p_task_id and is_current
  order by attempt_number desc
  limit 1;

  if p_evidence_item_id is not null then
    select * into item from public.evidence_items where id = p_evidence_item_id;
    if item.id is null then
      raise exception 'Evidência não encontrada' using errcode = 'no_data_found';
    end if;
    if length(btrim(coalesce(p_replaced_reason, ''))) < 5 then
      raise exception 'Indique o motivo da nova versão da evidência' using errcode = 'check_violation';
    end if;
    select coalesce(max(version_number), 0) + 1 into next_version
    from public.evidence_versions where evidence_item_id = item.id;
  else
    insert into public.evidence_items (
      organisation_id, submission_id, task_id, source_kind, kind, label, uploaded_by
    )
    values (task.organisation_id, current_submission, p_task_id, p_source_kind, p_kind,
            coalesce(nullif(btrim(p_label), ''), p_kind::text), actor)
    returning * into item;
    next_version := 1;
  end if;

  insert into public.evidence_versions (
    organisation_id, evidence_item_id, version_number, storage_path, content_text, content_json,
    file_name, mime_type, file_size_bytes, file_hash, captured_at, uploaded_by, replaced_reason
  )
  values (
    task.organisation_id, item.id, next_version, p_storage_path, p_content_text, p_content_json,
    p_file_name, p_mime_type, p_file_size_bytes, p_file_hash, p_captured_at, actor, p_replaced_reason
  );

  if current_submission is not null then
    perform app.refresh_submission_confidence(current_submission);
  end if;

  perform app.write_audit(
    task.organisation_id,
    case when next_version = 1 then 'evidence.created' else 'evidence.version_created' end,
    'evidence_item', item.id, null,
    jsonb_build_object('task_id', p_task_id, 'kind', p_kind, 'version', next_version),
    p_replaced_reason
  );

  select * into item from public.evidence_items where id = item.id;
  return item;
end;
$$;

grant execute on function public.add_evidence(
  uuid, app.evidence_kind, text, text, jsonb, text, text, text, bigint, text,
  timestamptz, uuid, text, app.evidence_source_kind
) to authenticated;
