-- =====================================================================
-- MANIFESTO PLATFORM - Demo seed (Cliente Zero)
-- A realistic pilot organisation. No real personal information.
--
-- Applied by:  npm run db:seed        (Supabase)
--              automatically          (browser demo mode)
--
-- All demo accounts use the password: Manifesto2026!
-- The seed is idempotent: running it twice does not duplicate anything.
-- =====================================================================

do $$
declare
  v_org_id uuid;
  -- people
  v_owner_id uuid; v_manager1_id uuid; v_manager2_id uuid;
  v_auditor1_id uuid; v_auditor2_id uuid; v_mentor_id uuid;
  pro_ids uuid[] := '{}';
  v_pro_id uuid;
  -- structure
  dept_ops uuid; dept_maint uuid; dept_admin uuid;
  team_warehouse uuid; team_shift_a uuid; team_maintenance uuid; team_finance uuid;
  loc_braga uuid; loc_porto uuid;
  cat_safety uuid; cat_technical uuid; cat_quality uuid; cat_admin uuid;
  skill_ids uuid[] := '{}';
  v_skill_id uuid;
  v_task_id uuid;
  v_submission_id uuid;
  v_validation_id uuid;
  v_dispute_id uuid;
  v_plan_id uuid;
  i integer;
  j integer;
  demo_names text[] := array[
    'Ana Ribeiro', 'Bruno Carvalho', 'Carla Nogueira', 'Diogo Fonseca', 'Eva Marques',
    'Filipe Antunes', 'Gabriela Sousa', 'Hugo Teixeira', 'Inês Barbosa', 'João Pereira'
  ];
  demo_emails text[] := array[
    'ana.ribeiro', 'bruno.carvalho', 'carla.nogueira', 'diogo.fonseca', 'eva.marques',
    'filipe.antunes', 'gabriela.sousa', 'hugo.teixeira', 'ines.barbosa', 'joao.pereira'
  ];
  skill_names text[] := array[
    'Operar empilhador retrátil em segurança',
    'Preparar relatório financeiro mensal',
    'Configurar fluxo de autenticação React',
    'Executar manutenção preventiva de equipamento industrial',
    'Resolver reclamação de cliente',
    'Validar stock de armazém',
    'Criar interface responsiva',
    'Inspecionar sistema hidráulico',
    'Executar procedimento de bloqueio e etiquetagem',
    'Conduzir auditoria interna de qualidade',
    'Elaborar plano de carga semanal',
    'Substituir rolamento de motor elétrico',
    'Registar não-conformidade no sistema',
    'Realizar receção qualitativa de mercadoria',
    'Calibrar instrumento de medição',
    'Preparar expedição para cliente internacional',
    'Executar limpeza técnica de linha de produção',
    'Formar novo colaborador em segurança básica',
    'Analisar indicador de produtividade de turno',
    'Gerir devolução de material defeituoso',
    'Operar ponte rolante',
    'Documentar procedimento operacional normalizado'
  ];
  skill_cats uuid[];
  task_titles text[] := array[
    'Inspeção mensal do empilhador FL-102',
    'Fecho financeiro de janeiro',
    'Implementar recuperação de palavra-passe',
    'Manutenção preventiva da linha 3',
    'Tratar reclamação do cliente Nordeste Lda',
    'Contagem cíclica do corredor B',
    'Adaptar painel de indicadores para telemóvel',
    'Verificar circuito hidráulico da prensa 2',
    'Aplicar bloqueio e etiquetagem na paragem programada',
    'Auditoria interna ao processo de receção',
    'Plano de carga da semana 6',
    'Substituir rolamento do motor M-14',
    'Registar não-conformidade do lote 88213',
    'Receção qualitativa da encomenda 4471',
    'Calibrar paquímetro digital PD-07',
    'Preparar expedição para cliente em Espanha',
    'Limpeza técnica da linha de enchimento',
    'Formação de segurança para novo operador',
    'Análise de produtividade do turno da noite',
    'Gerir devolução do material do lote 77120',
    'Inspeção trimestral da ponte rolante',
    'Documentar procedimento de arranque de linha',
    'Revisão do plano de emergência do armazém',
    'Atualizar matriz de competências da equipa',
    'Preparar relatório de indicadores para a direção'
  ];
begin
  -- Skip entirely if the demo organisation already exists.
  select id into v_org_id from public.organisations where slug = 'nortelog-demo';
  if v_org_id is not null then
    raise notice 'Demo seed already applied, skipping.';
    return;
  end if;

  -- -------------------------------------------------------------------
  -- Identities. Password hash corresponds to "Manifesto2026!".
  -- On Supabase the real hash is set by the auth service; locally the
  -- browser demo signs in through its own shim.
  -- -------------------------------------------------------------------
  insert into auth.users (email, email_confirmed_at, raw_user_meta_data)
  values ('sofia.marinho@nortelog.test', now(), jsonb_build_object('display_name', 'Sofia Marinho'))
  returning id into v_owner_id;

  insert into auth.users (email, email_confirmed_at, raw_user_meta_data)
  values ('rui.alves@nortelog.test', now(), jsonb_build_object('display_name', 'Rui Alves'))
  returning id into v_manager1_id;

  insert into auth.users (email, email_confirmed_at, raw_user_meta_data)
  values ('marta.silva@nortelog.test', now(), jsonb_build_object('display_name', 'Marta Silva'))
  returning id into v_manager2_id;

  insert into auth.users (email, email_confirmed_at, raw_user_meta_data)
  values ('paulo.costa@nortelog.test', now(), jsonb_build_object('display_name', 'Paulo Costa'))
  returning id into v_auditor1_id;

  insert into auth.users (email, email_confirmed_at, raw_user_meta_data)
  values ('helena.dias@nortelog.test', now(), jsonb_build_object('display_name', 'Helena Dias'))
  returning id into v_auditor2_id;

  insert into auth.users (email, email_confirmed_at, raw_user_meta_data)
  values ('carlos.mendes@nortelog.test', now(), jsonb_build_object('display_name', 'Carlos Mendes'))
  returning id into v_mentor_id;

  for i in 1 .. array_length(demo_names, 1) loop
    insert into auth.users (email, email_confirmed_at, raw_user_meta_data)
    values (demo_emails[i] || '@nortelog.test', now(),
            jsonb_build_object('display_name', demo_names[i]))
    returning id into v_pro_id;
    pro_ids := pro_ids || v_pro_id;
  end loop;

  -- -------------------------------------------------------------------
  -- Organisation
  -- -------------------------------------------------------------------
  insert into public.organisations (name, slug, status, accent_color, timezone, created_by)
  values ('NorteLog Operações', 'nortelog-demo', 'active', '#2563eb', 'Europe/Lisbon', v_owner_id)
  returning id into v_org_id;

  insert into public.organisation_memberships (organisation_id, user_id, role, status, job_title, joined_at)
  values
    (v_org_id, v_owner_id,    'org_owner',    'active', 'Diretora de Operações',      now() - interval '400 days'),
    (v_org_id, v_manager1_id, 'manager',      'active', 'Responsável de Armazém',     now() - interval '380 days'),
    (v_org_id, v_manager2_id, 'manager',      'active', 'Responsável de Manutenção',  now() - interval '350 days'),
    (v_org_id, v_auditor1_id, 'auditor',      'active', 'Auditor Interno',            now() - interval '300 days'),
    (v_org_id, v_auditor2_id, 'auditor',      'active', 'Auditora de Qualidade',      now() - interval '290 days'),
    (v_org_id, v_mentor_id,   'mentor',       'active', 'Formador Técnico',           now() - interval '280 days');

  for i in 1 .. array_length(pro_ids, 1) loop
    insert into public.organisation_memberships (organisation_id, user_id, role, status, job_title, joined_at)
    values (v_org_id, pro_ids[i], 'professional', 'active',
            case when i <= 4 then 'Operador de Armazém'
                 when i <= 7 then 'Técnico de Manutenção'
                 else 'Técnico Administrativo' end,
            now() - (interval '1 day' * (250 - i * 10)));
  end loop;

  -- -------------------------------------------------------------------
  -- Structure
  -- -------------------------------------------------------------------
  insert into public.locations (organisation_id, name, address)
  values (v_org_id, 'Centro Logístico de Braga', 'Zona Industrial, Braga')
  returning id into loc_braga;
  insert into public.locations (organisation_id, name, address)
  values (v_org_id, 'Unidade do Porto', 'Rua da Fábrica, Porto')
  returning id into loc_porto;

  insert into public.departments (organisation_id, name, code, description, created_by)
  values (v_org_id, 'Operações Logísticas', 'OPS', 'Armazém, expedição e receção', v_owner_id)
  returning id into dept_ops;
  insert into public.departments (organisation_id, name, code, description, created_by)
  values (v_org_id, 'Manutenção Industrial', 'MNT', 'Manutenção preventiva e corretiva', v_owner_id)
  returning id into dept_maint;
  insert into public.departments (organisation_id, name, code, description, created_by)
  values (v_org_id, 'Administração e Qualidade', 'ADM', 'Financeiro, qualidade e apoio', v_owner_id)
  returning id into dept_admin;

  insert into public.teams (organisation_id, department_id, location_id, name, description, created_by)
  values (v_org_id, dept_ops, loc_braga, 'Armazém - Turno A', 'Operação diurna', v_owner_id)
  returning id into team_warehouse;
  insert into public.teams (organisation_id, department_id, location_id, name, description, created_by)
  values (v_org_id, dept_ops, loc_braga, 'Armazém - Turno B', 'Operação noturna', v_owner_id)
  returning id into team_shift_a;
  insert into public.teams (organisation_id, department_id, location_id, name, description, created_by)
  values (v_org_id, dept_maint, loc_porto, 'Equipa de Manutenção', 'Intervenções técnicas', v_owner_id)
  returning id into team_maintenance;
  insert into public.teams (organisation_id, department_id, location_id, name, description, created_by)
  values (v_org_id, dept_admin, loc_braga, 'Administração', 'Financeiro e qualidade', v_owner_id)
  returning id into team_finance;

  insert into public.team_members (organisation_id, team_id, user_id, is_lead)
  values (v_org_id, team_warehouse, v_manager1_id, true),
         (v_org_id, team_maintenance, v_manager2_id, true);

  for i in 1 .. array_length(pro_ids, 1) loop
    insert into public.team_members (organisation_id, team_id, user_id)
    values (v_org_id,
            case when i <= 3 then team_warehouse
                 when i <= 5 then team_shift_a
                 when i <= 8 then team_maintenance
                 else team_finance end,
            pro_ids[i]);
  end loop;

  -- Working schedules
  for i in 1 .. array_length(pro_ids, 1) loop
    insert into public.work_schedules (organisation_id, user_id, weekly_hours, monthly_hours_target, works_nights)
    values (v_org_id, pro_ids[i], 40, 160, i between 4 and 5);
  end loop;

  -- -------------------------------------------------------------------
  -- Skills Atómicas
  -- -------------------------------------------------------------------
  insert into public.skill_categories (organisation_id, name, description, color, sort_order)
  values (v_org_id, 'Segurança', 'Competências críticas de segurança', '#dc2626', 1)
  returning id into cat_safety;
  insert into public.skill_categories (organisation_id, name, description, color, sort_order)
  values (v_org_id, 'Técnica', 'Competências técnicas e de manutenção', '#2563eb', 2)
  returning id into cat_technical;
  insert into public.skill_categories (organisation_id, name, description, color, sort_order)
  values (v_org_id, 'Qualidade', 'Controlo e garantia da qualidade', '#16a34a', 3)
  returning id into cat_quality;
  insert into public.skill_categories (organisation_id, name, description, color, sort_order)
  values (v_org_id, 'Administrativa', 'Processos administrativos e financeiros', '#7c3aed', 4)
  returning id into cat_admin;

  skill_cats := array[cat_safety, cat_technical, cat_quality, cat_admin];

  for i in 1 .. array_length(skill_names, 1) loop
    insert into public.skills (
      organisation_id, category_id, name, description, scope, difficulty,
      required_validations, validity_months, evidence_requirements, created_by,
      requires_independent_auditor
    )
    values (
      v_org_id,
      skill_cats[1 + (i % 4)],
      skill_names[i],
      'Competência atómica verificável: ' || lower(skill_names[i]) || '.',
      'organisation',
      1 + (i % 5),
      case when i % 4 = 0 then 2 else 1 end,
      case when i % 5 = 0 then 12 else null end,
      jsonb_build_array(
        jsonb_build_object('kind', 'photo', 'label', 'Registo fotográfico', 'mandatory', true),
        jsonb_build_object('kind', 'checklist', 'label', 'Lista de verificação', 'mandatory', i % 3 = 0)
      ),
      v_owner_id,
      i % 7 = 0
    )
    returning id into v_skill_id;
    skill_ids := skill_ids || v_skill_id;
  end loop;

  -- Prerequisites: a couple of realistic chains.
  insert into public.skill_prerequisites (skill_id, prerequisite_skill_id, relation)
  values (skill_ids[12], skill_ids[9], 'prerequisite'),  -- bearing swap needs lockout/tagout
         (skill_ids[21], skill_ids[1], 'prerequisite'),  -- overhead crane needs forklift safety
         (skill_ids[10], skill_ids[13], 'related');

  -- -------------------------------------------------------------------
  -- Reliability + Tier baseline so dashboards are not empty.
  -- Values are written directly here (seed runs as owner) and then the
  -- real engines take over from the first validation onwards.
  -- -------------------------------------------------------------------

  -- -------------------------------------------------------------------
  -- Tasks. A spread across every meaningful status.
  -- -------------------------------------------------------------------
  for i in 1 .. array_length(task_titles, 1) loop
    insert into public.tasks (
      organisation_id, department_id, team_id, location_id, title, description,
      expected_result, instructions, manager_notes, priority, risk_level, status,
      starts_at, due_at, estimated_hours, max_hours, evidence_requirements,
      required_validations, requires_independent_auditor, tags, created_by
    )
    values (
      v_org_id,
      case when i % 3 = 0 then dept_maint when i % 3 = 1 then dept_ops else dept_admin end,
      case when i % 4 = 0 then team_maintenance when i % 4 = 1 then team_warehouse
           when i % 4 = 2 then team_shift_a else team_finance end,
      case when i % 2 = 0 then loc_braga else loc_porto end,
      task_titles[i],
      'Executar a tarefa conforme o procedimento normalizado em vigor e registar a evidência exigida.',
      'Tarefa concluída, verificada e com evidência submetida.',
      'Siga a lista de verificação. Em caso de dúvida, contacte o responsável de turno antes de prosseguir.',
      case when i % 5 = 0 then 'Acompanhar de perto: tarefa usada para avaliação de competência.' else null end,
      (array['low', 'normal', 'normal', 'high', 'urgent']::app.task_priority[])[1 + (i % 5)],
      (array['low', 'low', 'medium', 'medium', 'high']::app.risk_level[])[1 + (i % 5)],
      'draft',
      now() - (interval '1 day' * (60 - i)),
      now() - (interval '1 day' * (55 - i)) + interval '5 days',
      2 + (i % 6),
      -- max_hours must always be >= estimated_hours (DB constraint).
      2 + (i % 6) + 2,
      jsonb_build_array(
        jsonb_build_object('kind', 'photo', 'label', 'Fotografia do trabalho concluído', 'mandatory', true),
        jsonb_build_object('kind', 'checklist', 'label', 'Lista de verificação preenchida', 'mandatory', i % 2 = 0)
      ),
      case when i % 6 = 0 then 2 else 1 end,
      i % 9 = 0,
      case when i % 3 = 0 then array['manutenção'] when i % 3 = 1 then array['armazém'] else array['administrativo'] end,
      case when i % 2 = 0 then v_manager1_id else v_manager2_id end
    )
    returning id into v_task_id;

    -- Associate one or two skills.
    insert into public.task_skills (organisation_id, task_id, skill_id)
    values (v_org_id, v_task_id, skill_ids[1 + (i % array_length(skill_ids, 1))]);
    if i % 3 = 0 then
      insert into public.task_skills (organisation_id, task_id, skill_id)
      values (v_org_id, v_task_id, skill_ids[1 + ((i + 5) % array_length(skill_ids, 1))])
      on conflict do nothing;
    end if;

    -- Assign to a professional (round robin).
    v_pro_id := pro_ids[1 + (i % array_length(pro_ids, 1))];
    insert into public.task_assignments (organisation_id, task_id, user_id, assigned_by, accepted_at)
    values (v_org_id, v_task_id, v_pro_id,
            case when i % 2 = 0 then v_manager1_id else v_manager2_id end,
            case when i % 7 = 0 then null else now() - (interval '1 day' * (50 - i)) end);

    -- Planned effort into the workload ledger.
    insert into public.workload_entries (organisation_id, user_id, task_id, entry_date, assigned_hours, source)
    values (v_org_id, v_pro_id, v_task_id, (now() - (interval '1 day' * (55 - i)))::date, 2 + (i % 6), 'assignment');

    -- Drive the task through its lifecycle. Statuses are set directly
    -- (the seed is a data fixture, not a user session), while remaining
    -- consistent with the allowed transitions.
    if i <= 14 then
      -- Completed and validated work.
      update public.tasks set status = 'assigned' where id = v_task_id;
      update public.tasks set status = 'accepted' where id = v_task_id;
      update public.tasks set status = 'in_progress', progress_percent = 60 where id = v_task_id;

      insert into public.submissions (
        organisation_id, task_id, submitted_by, attempt_number, summary, hours_spent, submitted_at
      )
      values (v_org_id, v_task_id, v_pro_id, 1,
              'Trabalho executado conforme o procedimento. Evidência anexada.',
              2 + (i % 5), now() - (interval '1 day' * (48 - i)))
      returning id into v_submission_id;

      insert into public.evidence_items (
        organisation_id, submission_id, task_id, source_kind, kind, label, uploaded_by, integrity_status
      )
      values (v_org_id, v_submission_id, v_task_id, 'professional_submission', 'photo',
              'Fotografia do trabalho concluído', v_pro_id, 'verified')
      returning id into v_skill_id; -- reuse variable as scratch

      insert into public.evidence_versions (
        organisation_id, evidence_item_id, version_number, storage_path, file_name,
        mime_type, file_size_bytes, file_hash, captured_at, uploaded_by
      )
      values (v_org_id, v_skill_id, 1, format('demo/%s/evidence-%s.jpg', v_org_id, i),
              format('evidencia-%s.jpg', i), 'image/jpeg', 250000 + i * 1000,
              encode(digest('demo-evidence-' || i::text, 'sha256'), 'hex'),
              now() - (interval '1 day' * (48 - i)), v_pro_id);

      -- Checklist evidence, and for some tasks an independent source too.
      insert into public.evidence_items (
        organisation_id, submission_id, task_id, source_kind, kind, label, uploaded_by, integrity_status
      )
      values (v_org_id, v_submission_id, v_task_id, 'professional_submission', 'checklist',
              'Lista de verificação', v_pro_id, 'verified')
      returning id into v_skill_id;
      insert into public.evidence_versions (
        organisation_id, evidence_item_id, version_number, content_json, uploaded_by
      )
      values (v_org_id, v_skill_id, 1,
              jsonb_build_object('itens', jsonb_build_array(
                jsonb_build_object('descricao', 'Equipamento parado em segurança', 'conforme', true),
                jsonb_build_object('descricao', 'EPI utilizado', 'conforme', true),
                jsonb_build_object('descricao', 'Área sinalizada', 'conforme', true))),
              v_pro_id);

      if i % 3 = 0 then
        insert into public.evidence_items (
          organisation_id, submission_id, task_id, source_kind, kind, label, uploaded_by, integrity_status
        )
        values (v_org_id, v_submission_id, v_task_id, 'sensor_device', 'measurement',
                'Leitura do sensor da linha', v_manager2_id, 'verified')
        returning id into v_skill_id;
        insert into public.evidence_versions (
          organisation_id, evidence_item_id, version_number, content_json, uploaded_by, captured_at
        )
        values (v_org_id, v_skill_id, 1,
                jsonb_build_object('pressao_bar', 4.2, 'temperatura_c', 38.5, 'dentro_do_limite', true),
                v_manager2_id, now() - (interval '1 day' * (48 - i)));
      end if;

      update public.tasks set status = 'submitted', submitted_at = now() - (interval '1 day' * (48 - i)),
                              progress_percent = 100
      where id = v_task_id;
      update public.tasks set status = 'under_review' where id = v_task_id;

      -- Confidence from the real engine.
      perform app.refresh_submission_confidence(v_submission_id);

      insert into public.validations (
        organisation_id, submission_id, task_id, reviewer_id, reviewer_role, decision,
        explanation, confidence, confidence_breakdown, quality_score, was_on_time,
        is_high_impact, requires_second_reviewer, created_at
      )
      select v_org_id, v_submission_id, v_task_id,
             case when i % 2 = 0 then v_manager1_id else v_manager2_id end,
             'manager', 'approve',
             'Trabalho conforme o procedimento. Evidência fotográfica e lista de verificação completas.',
             s.confidence, s.confidence_breakdown,
             3 + (i % 3), i % 8 <> 0, false, false,
             now() - (interval '1 day' * (47 - i))
      from public.submissions s where s.id = v_submission_id
      returning id into v_validation_id;

      update public.evidence_items set is_locked = true where submission_id = v_submission_id;
      update public.tasks set status = 'validated', completed_at = now() - (interval '1 day' * (47 - i))
      where id = v_task_id;

      -- Real skill validation through the engine, for every associated skill.
      perform app.register_skill_validation(
        v_org_id, v_pro_id, ts.skill_id, v_validation_id, v_task_id,
        (select s.confidence from public.submissions s where s.id = v_submission_id)
      )
      from public.task_skills ts where ts.task_id = v_task_id;

    elsif i <= 17 then
      update public.tasks set status = 'assigned' where id = v_task_id;
      update public.tasks set status = 'accepted' where id = v_task_id;
      update public.tasks set status = 'in_progress', progress_percent = 35 + i where id = v_task_id;
    elsif i = 18 then
      -- Awaiting review right now.
      update public.tasks set status = 'assigned' where id = v_task_id;
      update public.tasks set status = 'accepted' where id = v_task_id;
      update public.tasks set status = 'in_progress' where id = v_task_id;
      insert into public.submissions (organisation_id, task_id, submitted_by, attempt_number, summary, hours_spent)
      values (v_org_id, v_task_id, v_pro_id, 1, 'Submetido para validação.', 4)
      returning id into v_submission_id;
      insert into public.evidence_items (organisation_id, submission_id, task_id, kind, label, uploaded_by)
      values (v_org_id, v_submission_id, v_task_id, 'photo', 'Fotografia final', v_pro_id)
      returning id into v_skill_id;
      insert into public.evidence_versions (organisation_id, evidence_item_id, version_number,
                                            storage_path, file_name, mime_type, file_size_bytes, file_hash, uploaded_by)
      values (v_org_id, v_skill_id, 1, format('demo/%s/pending.jpg', v_org_id), 'pendente.jpg',
              'image/jpeg', 180000, encode(digest('pending-evidence', 'sha256'), 'hex'), v_pro_id);
      perform app.refresh_submission_confidence(v_submission_id);
      update public.tasks set status = 'submitted', submitted_at = now() - interval '6 hours',
                              progress_percent = 100 where id = v_task_id;
    elsif i = 19 then
      -- Correction requested.
      update public.tasks set status = 'assigned' where id = v_task_id;
      update public.tasks set status = 'accepted' where id = v_task_id;
      update public.tasks set status = 'in_progress' where id = v_task_id;
      insert into public.submissions (organisation_id, task_id, submitted_by, attempt_number, summary)
      values (v_org_id, v_task_id, v_pro_id, 1, 'Primeira tentativa.')
      returning id into v_submission_id;
      insert into public.evidence_items (organisation_id, submission_id, task_id, kind, label, uploaded_by)
      values (v_org_id, v_submission_id, v_task_id, 'text', 'Descrição do trabalho', v_pro_id)
      returning id into v_skill_id;
      insert into public.evidence_versions (organisation_id, evidence_item_id, version_number, content_text, uploaded_by)
      values (v_org_id, v_skill_id, 1, 'Trabalho concluído mas sem fotografia.', v_pro_id);
      perform app.refresh_submission_confidence(v_submission_id);
      update public.tasks set status = 'submitted', submitted_at = now() - interval '2 days' where id = v_task_id;
      update public.tasks set status = 'under_review' where id = v_task_id;
      insert into public.validations (
        organisation_id, submission_id, task_id, reviewer_id, reviewer_role, decision,
        explanation, confidence, quality_score, was_on_time, created_at
      )
      values (v_org_id, v_submission_id, v_task_id, v_manager1_id, 'manager', 'request_correction',
              'Falta o registo fotográfico obrigatório definido nos requisitos da tarefa.',
              'low_confidence', 2, true, now() - interval '1 day');
      update public.tasks set status = 'correction_requested' where id = v_task_id;
    elsif i = 20 then
      -- Blocked.
      update public.tasks set status = 'assigned' where id = v_task_id;
      update public.tasks set status = 'accepted' where id = v_task_id;
      update public.tasks set status = 'blocked',
                              blocked_reason = 'Aguarda peça de substituição do fornecedor.'
      where id = v_task_id;
    elsif i <= 22 then
      update public.tasks set status = 'scheduled' where id = v_task_id;
    else
      update public.tasks set status = 'assigned' where id = v_task_id;
    end if;
  end loop;

  -- -------------------------------------------------------------------
  -- Reliability + Tier for everybody, through the real engines.
  -- -------------------------------------------------------------------
  for i in 1 .. array_length(pro_ids, 1) loop
    perform app.recalculate_reliability(v_org_id, pro_ids[i], 'Cálculo inicial do piloto', null);
  end loop;

  -- -------------------------------------------------------------------
  -- Workload: one person comfortably over the warning threshold.
  -- -------------------------------------------------------------------
  insert into public.workload_entries (organisation_id, user_id, entry_date, worked_hours, overtime_hours, source)
  values (v_org_id, pro_ids[2], date_trunc('month', current_date)::date, 168, 12, 'import'),
         (v_org_id, pro_ids[2], date_trunc('month', current_date)::date + 1, 14, 6, 'import');

  insert into public.workload_alerts (
    organisation_id, user_id, level, period_start, period_end,
    hours_at_alert, threshold_hours, message
  )
  values (
    v_org_id, pro_ids[2], 'warning',
    date_trunc('month', current_date)::date,
    (date_trunc('month', current_date) + interval '1 month - 1 day')::date,
    182, 180,
    'Aviso: 182 h previstas, acima do limite de aviso de 180 h/mês.'
  );

  -- Night worker close to the critical threshold.
  insert into public.workload_entries (organisation_id, user_id, entry_date, worked_hours, night_hours, source)
  values (v_org_id, pro_ids[4], date_trunc('month', current_date)::date, 150, 60, 'import');

  -- -------------------------------------------------------------------
  -- Non-Decision case: contradictory evidence.
  -- -------------------------------------------------------------------
  select t.id into v_task_id from public.tasks t
  where t.organisation_id = v_org_id and t.status = 'validated'
  order by t.created_at limit 1;

  insert into public.non_decision_cases (
    organisation_id, subject_user_id, task_id, reason, explanation, status,
    evidence_requested, assigned_reviewer_id, opened_by
  )
  values (
    v_org_id, pro_ids[3], v_task_id, 'contradictory_evidence',
    'A leitura do sensor indica que a linha esteve parada durante o período declarado na submissão. '
    || 'Enquanto a divergência não for esclarecida não é aplicada qualquer penalização.',
    'evidence_requested',
    'Registo do sistema de supervisão referente ao turno em causa.',
    v_auditor1_id, v_auditor1_id
  );

  -- -------------------------------------------------------------------
  -- Disputes: one active, one resolved.
  -- -------------------------------------------------------------------
  select v.id into v_validation_id
  from public.validations v
  where v.organisation_id = v_org_id and v.decision = 'request_correction'
  limit 1;

  insert into public.disputes (
    organisation_id, claimant_id, contested_validation_id, subject, reason,
    requested_resolution, status, respondent_id, assigned_reviewer_id, assigned_at,
    submitted_at, response_due_at
  )
  values (
    v_org_id,
    (select ta.user_id from public.task_assignments ta
      join public.validations v on v.task_id = ta.task_id
      where v.id = v_validation_id limit 1),
    v_validation_id,
    'Contesto o pedido de correção',
    'A fotografia foi enviada por email ao responsável de turno no próprio dia, porque a aplicação '
    || 'estava indisponível. Considero que o requisito foi cumprido dentro do prazo previsto.',
    'Aceitação da submissão original e reposição do indicador de pontualidade.',
    'under_independent_review', v_manager1_id, v_auditor1_id, now() - interval '2 days',
    now() - interval '2 days', now() + interval '12 days'
  )
  returning id into v_dispute_id;

  insert into public.dispute_participants (organisation_id, dispute_id, user_id, role)
  select v_org_id, v_dispute_id, d.claimant_id, 'claimant' from public.disputes d where d.id = v_dispute_id;
  insert into public.dispute_participants (organisation_id, dispute_id, user_id, role)
  values (v_org_id, v_dispute_id, v_manager1_id, 'respondent'),
         (v_org_id, v_dispute_id, v_auditor1_id, 'reviewer');

  insert into public.dispute_messages (organisation_id, dispute_id, author_id, body)
  select v_org_id, v_dispute_id, d.claimant_id,
         'Junto o email enviado às 17h34 com a fotografia em anexo.'
  from public.disputes d where d.id = v_dispute_id;
  insert into public.dispute_messages (organisation_id, dispute_id, author_id, body)
  values (v_org_id, v_dispute_id, v_auditor1_id,
          'Recebido. Vou confirmar o registo de indisponibilidade da aplicação nesse período.');

  -- Resolved dispute (upheld).
  select t.id into v_task_id from public.tasks t
  where t.organisation_id = v_org_id and t.status = 'validated' order by t.created_at desc limit 1;

  insert into public.disputes (
    organisation_id, claimant_id, contested_task_id, subject, reason, requested_resolution,
    status, respondent_id, assigned_reviewer_id, assigned_at, submitted_at, resolved_at
  )
  values (
    v_org_id, pro_ids[6], v_task_id,
    'Contesto a avaliação de qualidade atribuída',
    'A avaliação não teve em conta que a intervenção decorreu com a linha em funcionamento, '
    || 'condição que estava fora do previsto no procedimento normalizado.',
    'Reavaliação da pontuação de qualidade.',
    'resolved', v_manager2_id, v_auditor2_id, now() - interval '30 days',
    now() - interval '30 days', now() - interval '18 days'
  )
  returning id into v_dispute_id;

  insert into public.dispute_participants (organisation_id, dispute_id, user_id, role)
  values (v_org_id, v_dispute_id, pro_ids[6], 'claimant'),
         (v_org_id, v_dispute_id, v_manager2_id, 'respondent'),
         (v_org_id, v_dispute_id, v_auditor2_id, 'reviewer');

  insert into public.dispute_resolutions (
    organisation_id, dispute_id, resolved_by, outcome, original_decision, final_decision,
    decisive_evidence, reasoning, reliability_recalculated, resolved_at
  )
  values (
    v_org_id, v_dispute_id, v_auditor2_id, 'upheld',
    'Avaliação de qualidade 2 em 5',
    'Avaliação corrigida para 4 em 5 e indicador recalculado.',
    'Registo do sistema de supervisão confirmando que a linha esteve em funcionamento durante a intervenção.',
    'A evidência independente confirma a versão do profissional. A condição de execução não constava '
    || 'do procedimento e não pode ser-lhe imputada. A avaliação original é revista.',
    true, now() - interval '18 days'
  );

  -- -------------------------------------------------------------------
  -- Development plans and mentorship
  -- -------------------------------------------------------------------
  insert into public.mentor_assignments (organisation_id, mentor_id, mentee_id, focus, created_by)
  values (v_org_id, v_mentor_id, pro_ids[8], 'Progressão para manutenção autónoma', v_owner_id),
         (v_org_id, v_mentor_id, pro_ids[3], 'Consolidação de competências de segurança', v_owner_id);

  insert into public.development_plans (
    organisation_id, user_id, title, goal, rationale, mentor_id, status,
    target_date, progress_percent, created_by
  )
  values (
    v_org_id, pro_ids[8],
    'Plano de desenvolvimento - Manutenção autónoma',
    'Validar as competências necessárias para intervir de forma autónoma na linha 3.',
    'Identificado pelo motor de recomendações: falta o pré-requisito de bloqueio e etiquetagem.',
    v_mentor_id, 'active', current_date + 90, 40, v_manager2_id
  )
  returning id into v_plan_id;

  insert into public.development_plan_items (
    organisation_id, development_plan_id, target_skill_id, description, required_evidence, sort_order, is_completed
  )
  values
    (v_org_id, v_plan_id, skill_ids[9], 'Concluir formação de bloqueio e etiquetagem',
     'Certificado de formação e demonstração prática', 1, true),
    (v_org_id, v_plan_id, skill_ids[12], 'Executar substituição de rolamento acompanhada',
     'Registo fotográfico e validação do formador', 2, false),
    (v_org_id, v_plan_id, skill_ids[4], 'Realizar manutenção preventiva completa',
     'Lista de verificação assinada', 3, false);

  insert into public.development_plans (
    organisation_id, user_id, title, goal, mentor_id, status, target_date, progress_percent, created_by
  )
  values (
    v_org_id, pro_ids[3], 'Plano de desenvolvimento - Segurança operacional',
    'Consolidar as competências de segurança do armazém.',
    v_mentor_id, 'proposed', current_date + 120, 0, v_manager1_id
  );

  -- -------------------------------------------------------------------
  -- Pilot groups (for the 12-18 month validation model)
  -- -------------------------------------------------------------------
  insert into public.pilot_groups (organisation_id, name, kind, description)
  values (v_org_id, 'Grupo Piloto - Armazém', 'pilot', 'Equipa que usa a plataforma desde o início.'),
         (v_org_id, 'Grupo de Controlo - Manutenção', 'control', 'Equipa avaliada pelo método tradicional.');

  insert into public.pilot_group_members (organisation_id, pilot_group_id, user_id)
  select v_org_id, pg.id, pro_ids[idx]
  from public.pilot_groups pg, generate_series(1, 5) as idx
  where pg.organisation_id = v_org_id and pg.kind = 'pilot';

  insert into public.pilot_group_members (organisation_id, pilot_group_id, user_id)
  select v_org_id, pg.id, pro_ids[idx]
  from public.pilot_groups pg, generate_series(6, 10) as idx
  where pg.organisation_id = v_org_id and pg.kind = 'control';

  -- -------------------------------------------------------------------
  -- Tier review for everyone, using the real engine.
  -- -------------------------------------------------------------------
  for i in 1 .. array_length(pro_ids, 1) loop
    perform public.run_tier_review(v_org_id, pro_ids[i], 'Avaliação inicial do piloto Cliente Zero');
  end loop;

  -- A couple of people are placed higher to show a realistic distribution.
  insert into public.tier_history (
    organisation_id, user_id, previous_tier, previous_sublevel, new_tier, new_sublevel,
    movement, reason, is_manual_override, override_reason, overridden_by, confidence
  )
  select v_org_id, pro_ids[1], ts.tier, ts.sublevel, 'C', 'C+', 'manual_override',
         'Reconhecimento de experiência anterior validada em auditoria de entrada no piloto.',
         true, 'Reconhecimento de experiência anterior validada em auditoria de entrada no piloto.',
         v_owner_id, 'medium_confidence'
  from public.tier_scores ts where ts.user_id = pro_ids[1] and ts.organisation_id = v_org_id;

  update public.tier_scores set tier = 'C', sublevel = 'C+'
  where organisation_id = v_org_id and user_id = pro_ids[1];

  insert into public.tier_history (
    organisation_id, user_id, previous_tier, previous_sublevel, new_tier, new_sublevel,
    movement, reason, is_manual_override, override_reason, overridden_by, confidence
  )
  select v_org_id, pro_ids[6], ts.tier, ts.sublevel, 'D', 'D+', 'manual_override',
         'Reconhecimento de certificação técnica externa verificada pela direção.',
         true, 'Reconhecimento de certificação técnica externa verificada pela direção.',
         v_owner_id, 'medium_confidence'
  from public.tier_scores ts where ts.user_id = pro_ids[6] and ts.organisation_id = v_org_id;

  update public.tier_scores set tier = 'D', sublevel = 'D+'
  where organisation_id = v_org_id and user_id = pro_ids[6];

  -- -------------------------------------------------------------------
  -- Notifications
  -- -------------------------------------------------------------------
  perform app.notify(v_org_id, pro_ids[2], 'workload_warning', 'Aviso de carga de trabalho',
    'Está acima do limite de aviso de 180 h neste mês. Fale com o seu responsável.',
    'workload', null, 'warning', '/workload');
  perform app.notify(v_org_id, pro_ids[3], 'non_decision_opened', 'Caso em Não-Decisão',
    'Existe uma divergência entre a sua submissão e o registo do sensor. Nenhuma penalização será aplicada '
    || 'enquanto o caso for analisado.', 'non_decision', null, 'warning');
  perform app.notify(v_org_id, v_manager1_id, 'submission_received', 'Submissão aguarda validação',
    'Existe uma submissão pendente de revisão.', 'task', null, 'info');
  perform app.notify(v_org_id, v_auditor1_id, 'auditor_assigned', 'Disputa atribuída',
    'Foi-lhe atribuída uma disputa para revisão independente.', 'dispute', v_dispute_id, 'warning');

  raise notice 'Demo seed applied: organisation % with % professionals.', v_org_id, array_length(pro_ids, 1);
end
$$;
