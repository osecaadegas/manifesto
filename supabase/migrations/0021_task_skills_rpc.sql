-- =====================================================================
-- MANIFESTO PLATFORM - 0021 Task skill association
-- Associating Skills Atómicas with a task in one audited call, so the
-- client never has to issue a loop of inserts (and cannot half-finish it).
-- =====================================================================

create or replace function public.set_task_skills(
  p_task_id uuid,
  p_skill_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path = public, app, pg_temp
as $$
declare
  task public.tasks;
  affected integer := 0;
begin
  select * into task from public.tasks where id = p_task_id;
  if task.id is null then
    raise exception 'Tarefa não encontrada' using errcode = 'no_data_found';
  end if;

  if not app.has_role(task.organisation_id, array['org_owner', 'manager']::app.membership_role[]) then
    raise exception 'Apenas gestores podem associar competências a uma tarefa'
      using errcode = 'insufficient_privilege';
  end if;

  -- Every referenced skill must belong to this organisation (or be global).
  if exists (
    select 1
    from unnest(coalesce(p_skill_ids, '{}')) as requested(skill_id)
    left join public.skills s on s.id = requested.skill_id
    where s.id is null
       or (s.scope = 'organisation' and s.organisation_id <> task.organisation_id)
  ) then
    raise exception 'Uma das competências indicadas não pertence a esta organização'
      using errcode = 'insufficient_privilege';
  end if;

  delete from public.task_skills
  where task_id = p_task_id
    and skill_id <> all (coalesce(p_skill_ids, '{}'));

  insert into public.task_skills (organisation_id, task_id, skill_id)
  select task.organisation_id, p_task_id, requested.skill_id
  from unnest(coalesce(p_skill_ids, '{}')) as requested(skill_id)
  on conflict (task_id, skill_id) do nothing;

  get diagnostics affected = row_count;

  perform app.write_audit(
    task.organisation_id, 'task.skills_updated', 'task', p_task_id,
    null, jsonb_build_object('skill_ids', p_skill_ids), null
  );

  return affected;
end;
$$;

grant execute on function public.set_task_skills(uuid, uuid[]) to authenticated;
