-- =====================================================================
-- MANIFESTO PLATFORM - 0020 Dashboard read models
-- One place where the dashboard queries live, so the UI never has to
-- assemble business meaning out of raw tables.
-- All of these respect RLS (security_invoker views / definer functions
-- that re-check membership).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Professional dashboard
-- ---------------------------------------------------------------------
create or replace function app.professional_dashboard(
  p_organisation_id uuid,
  p_user_id uuid default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
declare
  target uuid := coalesce(p_user_id, app.current_user_id());
  result jsonb;
  snap record;
begin
  if target <> app.current_user_id()
     and not app.has_role(p_organisation_id, array['org_owner', 'manager', 'auditor', 'mentor']::app.membership_role[]) then
    raise exception 'Sem acesso ao painel deste profissional' using errcode = 'insufficient_privilege';
  end if;
  if not app.is_member(p_organisation_id) then
    raise exception 'Sem acesso a esta organização' using errcode = 'insufficient_privilege';
  end if;

  select * into snap from app.workload_snapshot(p_organisation_id, target);

  result := jsonb_build_object(
    'tier', (
      select jsonb_build_object('tier', ts.tier, 'sublevel', ts.sublevel,
                                'composite_score', ts.composite_score, 'confidence', ts.confidence,
                                'is_provisional', ts.is_provisional, 'last_reviewed_at', ts.last_reviewed_at)
      from public.tier_scores ts
      where ts.organisation_id = p_organisation_id and ts.user_id = target
    ),
    'reliability', (
      select jsonb_build_object('score', rs.score, 'factors', rs.factors, 'weights', rs.weights,
                                'sample_size', rs.sample_size, 'is_provisional', rs.is_provisional)
      from public.reliability_scores rs
      where rs.organisation_id = p_organisation_id and rs.user_id = target
    ),
    'workload', jsonb_build_object(
      'total_hours', snap.total_hours, 'warning_hours', snap.warning_hours,
      'critical_hours', snap.critical_hours, 'block_hours', snap.block_hours,
      'level', snap.level, 'percent_of_block', snap.percent_of_block,
      'consecutive_workdays', snap.consecutive_workdays, 'cross_org_hours', snap.cross_org_hours
    ),
    'active_tasks', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'reference', t.reference, 'title', t.title, 'status', t.status,
        'priority', t.priority, 'due_at', t.due_at, 'progress_percent', t.progress_percent,
        'is_overdue', t.due_at is not null and t.due_at < now()
      ) order by t.due_at nulls last)
      from public.tasks t
      join public.task_assignments ta on ta.task_id = t.id and ta.user_id = target and ta.unassigned_at is null
      where t.organisation_id = p_organisation_id
        and t.status in ('assigned', 'accepted', 'in_progress', 'blocked', 'correction_requested')
    ), '[]'::jsonb),
    'pending_review', coalesce((
      select count(*) from public.tasks t
      join public.task_assignments ta on ta.task_id = t.id and ta.user_id = target
      where t.organisation_id = p_organisation_id and t.status in ('submitted', 'under_review')
    ), 0),
    'recent_validations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'task_title', t.title, 'decision', v.decision, 'confidence', v.confidence,
        'explanation', v.explanation, 'decided_at', v.created_at
      ) order by v.created_at desc)
      from (
        select v.* from public.validations v
        join public.task_assignments ta on ta.task_id = v.task_id and ta.user_id = target
        where v.organisation_id = p_organisation_id
        order by v.created_at desc limit 5
      ) v
      join public.tasks t on t.id = v.task_id
    ), '[]'::jsonb),
    'skills_summary', (
      select jsonb_build_object(
        'validated', count(*) filter (where ps.status in ('validated', 'advanced')),
        'in_development', count(*) filter (where ps.status in ('in_development', 'demonstrated')),
        'expiring_soon', count(*) filter (
          where ps.expires_at is not null and ps.expires_at <= now() + interval '90 days'
            and ps.status in ('validated', 'advanced')),
        'expired', count(*) filter (where ps.status = 'expired')
      )
      from public.professional_skills ps
      where ps.organisation_id = p_organisation_id and ps.user_id = target
    ),
    'open_disputes', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.id, 'reference', d.reference,
                                          'subject', d.subject, 'status', d.status))
      from public.disputes d
      where d.organisation_id = p_organisation_id and d.claimant_id = target
        and d.status not in ('resolved', 'withdrawn')
    ), '[]'::jsonb),
    'non_decision_cases', coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'reason', n.reason,
                                          'explanation', n.explanation, 'status', n.status))
      from public.non_decision_cases n
      where n.organisation_id = p_organisation_id and n.subject_user_id = target and n.status <> 'closed'
    ), '[]'::jsonb),
    'development_plans', coalesce((
      select jsonb_agg(jsonb_build_object('id', dp.id, 'title', dp.title, 'goal', dp.goal,
                                          'status', dp.status, 'progress_percent', dp.progress_percent,
                                          'target_date', dp.target_date))
      from public.development_plans dp
      where dp.organisation_id = p_organisation_id and dp.user_id = target
        and dp.status in ('proposed', 'active', 'in_review')
    ), '[]'::jsonb),
    'unread_notifications', coalesce((
      select count(*) from public.notifications n
      where n.user_id = target and n.read_at is null
    ), 0)
  );

  return result;
end;
$$;

grant execute on function app.professional_dashboard(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Manager dashboard
-- ---------------------------------------------------------------------
create or replace function app.manager_dashboard(p_organisation_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
begin
  if not app.has_role(p_organisation_id, array['org_owner', 'manager']::app.membership_role[]) then
    raise exception 'Sem acesso ao painel de gestão' using errcode = 'insufficient_privilege';
  end if;

  return jsonb_build_object(
    'pending_validations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'submission_id', s.id, 'task_id', t.id, 'task_reference', t.reference,
        'task_title', t.title, 'submitted_by', p.display_name, 'submitted_at', s.submitted_at,
        'confidence', s.confidence, 'risk_level', t.risk_level,
        'waiting_hours', round(extract(epoch from (now() - s.submitted_at)) / 3600)
      ) order by s.submitted_at)
      from public.submissions s
      join public.tasks t on t.id = s.task_id
      join public.profiles p on p.id = s.submitted_by
      where s.organisation_id = p_organisation_id
        and s.is_current
        and t.status in ('submitted', 'under_review')
    ), '[]'::jsonb),
    'tasks_at_risk', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'reference', t.reference, 'title', t.title, 'status', t.status,
        'due_at', t.due_at, 'days_overdue', greatest(0, extract(day from (now() - t.due_at))::integer)
      ) order by t.due_at)
      from public.tasks t
      where t.organisation_id = p_organisation_id
        and t.due_at is not null
        and t.due_at < now() + interval '3 days'
        and t.status in ('assigned', 'accepted', 'in_progress', 'blocked')
    ), '[]'::jsonb),
    'team_workload', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', m.user_id, 'display_name', p.display_name,
        'total_hours', ws.total_hours, 'level', ws.level, 'percent_of_block', ws.percent_of_block
      ) order by ws.total_hours desc)
      from public.organisation_memberships m
      join public.profiles p on p.id = m.user_id
      cross join lateral app.workload_snapshot(p_organisation_id, m.user_id) ws
      where m.organisation_id = p_organisation_id
        and m.status = 'active'
        and m.role = 'professional'
    ), '[]'::jsonb),
    'blocked_workers', coalesce((
      select jsonb_agg(distinct jsonb_build_object('user_id', wa.user_id, 'display_name', p.display_name,
                                                   'level', wa.level, 'message', wa.message))
      from public.workload_alerts wa
      join public.profiles p on p.id = wa.user_id
      where wa.organisation_id = p_organisation_id
        and wa.level = 'blocking'
        and wa.created_at >= now() - interval '30 days'
    ), '[]'::jsonb),
    'tier_distribution', coalesce((
      select jsonb_object_agg(tier, n)
      from (
        select ts.tier::text as tier, count(*) as n
        from public.tier_scores ts
        where ts.organisation_id = p_organisation_id
        group by ts.tier
      ) x
    ), '{}'::jsonb),
    'open_disputes', coalesce((
      select count(*) from public.disputes d
      where d.organisation_id = p_organisation_id and d.status not in ('resolved', 'withdrawn')
    ), 0),
    'overturned_decisions', coalesce((
      select count(*) from public.validations v
      where v.organisation_id = p_organisation_id
        and v.reviewer_id = actor
        and v.reversed_at is not null
    ), 0),
    'my_deadline_accuracy', coalesce((
      select round(count(*) filter (where v.was_on_time)::numeric
                   / nullif(count(*) filter (where v.was_on_time is not null), 0) * 100, 1)
      from public.validations v
      join public.tasks t on t.id = v.task_id
      where v.organisation_id = p_organisation_id and t.created_by = actor
    ), 0),
    'skill_gaps', coalesce((
      select jsonb_agg(jsonb_build_object('skill', s.name, 'validated_people', cnt))
      from (
        select ts.skill_id, count(distinct ps.user_id) filter (
                 where ps.status in ('validated', 'advanced')) as cnt
        from public.task_skills ts
        left join public.professional_skills ps
          on ps.skill_id = ts.skill_id and ps.organisation_id = p_organisation_id
        where ts.organisation_id = p_organisation_id
        group by ts.skill_id
        having count(distinct ps.user_id) filter (where ps.status in ('validated', 'advanced')) <= 1
        limit 10
      ) gaps
      join public.skills s on s.id = gaps.skill_id
    ), '[]'::jsonb)
  );
end;
$$;

grant execute on function app.manager_dashboard(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Auditor dashboard
-- ---------------------------------------------------------------------
create or replace function app.auditor_dashboard(p_organisation_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
declare
  actor uuid := app.current_user_id();
begin
  if not app.has_role(p_organisation_id, array['org_owner', 'auditor']::app.membership_role[]) then
    raise exception 'Sem acesso ao painel de auditoria' using errcode = 'insufficient_privilege';
  end if;

  return jsonb_build_object(
    'awaiting_second_review', coalesce((
      select jsonb_agg(jsonb_build_object(
        'validation_id', v.id, 'task_title', t.title, 'task_reference', t.reference,
        'decision', v.decision, 'confidence', v.confidence, 'reviewer', p.display_name,
        'is_high_impact', v.is_high_impact, 'created_at', v.created_at
      ) order by v.created_at)
      from public.validations v
      join public.tasks t on t.id = v.task_id
      join public.profiles p on p.id = v.reviewer_id
      where v.organisation_id = p_organisation_id
        and v.requires_second_reviewer
        and v.second_reviewed_at is null
        and v.reviewer_id <> actor
    ), '[]'::jsonb),
    'non_decision_cases', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'reason', n.reason, 'explanation', n.explanation, 'status', n.status,
        'subject', p.display_name, 'opened_at', n.created_at,
        'assigned_to_me', n.assigned_reviewer_id = actor
      ) order by n.created_at)
      from public.non_decision_cases n
      left join public.profiles p on p.id = n.subject_user_id
      where n.organisation_id = p_organisation_id and n.status <> 'closed'
    ), '[]'::jsonb),
    'open_appeals', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', d.id, 'reference', d.reference, 'subject', d.subject, 'status', d.status,
        'claimant', p.display_name, 'response_due_at', d.response_due_at,
        'assigned_to_me', d.assigned_reviewer_id = actor,
        'days_open', extract(day from (now() - d.created_at))::integer
      ) order by d.response_due_at nulls last)
      from public.disputes d
      join public.profiles p on p.id = d.claimant_id
      where d.organisation_id = p_organisation_id and d.status not in ('resolved', 'withdrawn')
    ), '[]'::jsonb),
    'evidence_conflicts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'evidence_item_id', ei.id, 'task_title', t.title, 'kind', ei.kind,
        'integrity_status', ei.integrity_status
      ))
      from public.evidence_items ei
      join public.tasks t on t.id = ei.task_id
      where ei.organisation_id = p_organisation_id
        and ei.integrity_status in ('suspect', 'quarantined', 'missing')
    ), '[]'::jsonb),
    'declared_conflicts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'dispute_reference', d.reference, 'user', p.display_name, 'note', dp.conflict_note
      ))
      from public.dispute_participants dp
      join public.disputes d on d.id = dp.dispute_id
      join public.profiles p on p.id = dp.user_id
      where dp.organisation_id = p_organisation_id and dp.conflict_declared
    ), '[]'::jsonb),
    'my_review_history', coalesce((
      select count(*) from public.validations v
      where v.organisation_id = p_organisation_id
        and (v.reviewer_id = actor or v.second_reviewer_id = actor)
    ), 0)
  );
end;
$$;

grant execute on function app.auditor_dashboard(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Organisation dashboard
-- ---------------------------------------------------------------------
create or replace function app.organisation_dashboard(p_organisation_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
begin
  if not app.has_role(p_organisation_id, array['org_owner', 'manager', 'auditor']::app.membership_role[]) then
    raise exception 'Sem acesso ao painel da organização' using errcode = 'insufficient_privilege';
  end if;

  return jsonb_build_object(
    'members', (
      select jsonb_build_object(
        'total', count(distinct m.user_id),
        'by_role', coalesce(jsonb_object_agg(m.role, m.n), '{}'::jsonb)
      )
      from (
        select role, user_id, count(*) over (partition by role) as n
        from public.organisation_memberships
        where organisation_id = p_organisation_id and status = 'active'
      ) m
    ),
    'kpis', coalesce((
      select jsonb_object_agg(k.metric_key, jsonb_build_object(
        'value', k.metric_value, 'unit', k.unit, 'description', k.description))
      from app.pilot_kpis(p_organisation_id) k
    ), '{}'::jsonb),
    'tier_distribution', coalesce((
      select jsonb_object_agg(tier, n)
      from (select ts.tier::text as tier, count(*) as n from public.tier_scores ts
            where ts.organisation_id = p_organisation_id group by ts.tier) x
    ), '{}'::jsonb),
    'confidence_distribution', coalesce((
      select jsonb_object_agg(confidence, n)
      from (select v.confidence::text as confidence, count(*) as n from public.validations v
            where v.organisation_id = p_organisation_id group by v.confidence) x
    ), '{}'::jsonb),
    'skill_coverage', coalesce((
      select jsonb_agg(jsonb_build_object('skill', s.name, 'people', cnt) order by cnt desc)
      from (
        select ps.skill_id, count(distinct ps.user_id) as cnt
        from public.professional_skills ps
        where ps.organisation_id = p_organisation_id and ps.status in ('validated', 'advanced')
        group by ps.skill_id
        limit 15
      ) c
      join public.skills s on s.id = c.skill_id
    ), '[]'::jsonb),
    'workload_risk', coalesce((
      select jsonb_build_object(
        'warning', count(*) filter (where ws.level = 'warning'),
        'critical', count(*) filter (where ws.level = 'critical'),
        'blocking', count(*) filter (where ws.level = 'blocking')
      )
      from public.organisation_memberships m
      cross join lateral app.workload_snapshot(p_organisation_id, m.user_id) ws
      where m.organisation_id = p_organisation_id and m.status = 'active'
    ), '{}'::jsonb),
    'reversed_decisions', coalesce((
      select count(*) from public.validations v
      where v.organisation_id = p_organisation_id and v.reversed_at is not null
    ), 0)
  );
end;
$$;

grant execute on function app.organisation_dashboard(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Platform dashboard (super admin only)
-- ---------------------------------------------------------------------
create or replace function app.platform_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
begin
  if not app.is_platform_admin() then
    raise exception 'Apenas administradores da plataforma' using errcode = 'insufficient_privilege';
  end if;

  return jsonb_build_object(
    'organisations', (
      select jsonb_build_object(
        'total', count(*),
        'by_status', coalesce(jsonb_object_agg(status, n), '{}'::jsonb))
      from (select status::text, count(*) as n from public.organisations group by status) x
    ),
    'active_users', (select count(distinct user_id) from public.organisation_memberships where status = 'active'),
    'tasks_total', (select count(*) from public.tasks),
    'validations_total', (select count(*) from public.validations),
    'disputes_total', (select count(*) from public.disputes),
    'non_decision_total', (select count(*) from public.non_decision_cases),
    'storage_bytes', (select coalesce(sum(file_size_bytes), 0) from public.evidence_versions),
    'security_events_7d', (
      select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb)
      from (select kind::text, count(*) as n from public.security_events
            where created_at >= now() - interval '7 days' group by kind) x
    ),
    'failed_notification_deliveries', (
      select count(*) from public.notification_deliveries where status = 'failed'
    ),
    'subscriptions', (
      select coalesce(jsonb_object_agg(status, n), '{}'::jsonb)
      from (select status::text, count(*) as n from public.subscriptions group by status) x
    ),
    'impersonation_sessions_30d', (
      select count(*) from public.impersonation_sessions where started_at >= now() - interval '30 days'
    )
  );
end;
$$;

grant execute on function app.platform_dashboard() to authenticated;
