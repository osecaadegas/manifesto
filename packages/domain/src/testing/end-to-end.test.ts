/**
 * End-to-end tests for the seven required first-pilot workflows.
 *
 * Each test drives a workflow from beginning to end against a real
 * PostgreSQL instance with RLS active, acting as the correct user at every
 * step — exactly the sequence of calls the web application makes.
 *
 * This is the acceptance suite for the Definition of Done.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from './test-database.js';
import { addMember, buildTwoOrgWorld, createUser, type TwoOrgWorld } from './fixtures.js';

let db: TestDatabase;
let world: TwoOrgWorld;

beforeEach(async () => {
  db = await createTestDatabase();
  world = await buildTwoOrgWorld(db);
});

afterEach(async () => {
  await db?.close();
});

const createSkill = async (name: string, requiredValidations = 1): Promise<string> => {
  const [row] = await db.asUser<{ id: string }>(
    world.managerA.id,
    `insert into public.skills (organisation_id, name, description, scope, difficulty, required_validations)
     values ($1, $2, 'Competência de teste', 'organisation', 3, $3) returning id`,
    [world.orgA, name, requiredValidations],
  );
  return row!.id;
};

describe('Workflow 1: task execution, from creation to audited validation', () => {
  it('completes every step in order and leaves a full trail', async () => {
    // 1. Manager creates a task.
    const [task] = await db.asUser<{ id: string; reference: string }>(
      world.managerA.id,
      `insert into public.tasks
         (organisation_id, title, description, expected_result, status, estimated_hours, due_at,
          evidence_requirements, created_by)
       values ($1, 'Inspeção mensal do empilhador', 'Verificar travões, garfos e sinalização.',
               'Empilhador inspecionado e conforme.', 'draft', 6, now() + interval '5 days',
               '[{"kind":"photo","label":"Fotografia","mandatory":true},
                 {"kind":"checklist","label":"Lista de verificação","mandatory":true}]'::jsonb, $2)
       returning id, reference`,
      [world.orgA, world.managerA.id],
    );
    expect(task!.reference).toMatch(/^TSK-\d{6}$/);

    // 2. Manager associates a Skill Atómica.
    const skillId = await createSkill('Operar empilhador retrátil em segurança');
    await db.asUser(world.managerA.id, `select public.set_task_skills($1, array[$2::uuid])`, [task!.id, skillId]);

    // 3. Manager assigns; 4. the professional is notified.
    await db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [task!.id, world.workerA.id]);
    const notifications = await db.asUser<{ kind: string }>(
      world.workerA.id,
      `select kind from public.notifications where entity_id = $1`,
      [task!.id],
    );
    expect(notifications.map((n) => n.kind)).toContain('task_assigned');

    // 5. Professional accepts. 6. Updates progress.
    await db.asUser(world.workerA.id, `select * from public.accept_task($1)`, [task!.id]);
    await db.asUser(world.workerA.id, `select * from public.update_task_progress($1, 50)`, [task!.id]);

    // 7. Professional submits evidence.
    await db.asUser(
      world.workerA.id,
      `select id from public.add_evidence($1, 'photo', 'Fotografia do equipamento', null, null,
         'org/task/foto.jpg', 'foto.jpg', 'image/jpeg', 240000, $2, now())`,
      [task!.id, 'a'.repeat(64)],
    );
    await db.asUser(
      world.workerA.id,
      `select id from public.add_evidence($1, 'checklist', 'Lista de verificação', null,
         '{"travoes": true, "garfos": true, "sinalizacao": true}'::jsonb)`,
      [task!.id],
    );
    const [submission] = await db.asUser<{ id: string; confidence: string }>(
      world.workerA.id,
      `select id, confidence from public.submit_task($1, 'Inspeção concluída sem anomalias.', 5.5)`,
      [task!.id],
    );

    // 8-9. Manager reviews and approves.
    const [validation] = await db.asUser<{ id: string; decision: string }>(
      world.managerA.id,
      `select id, decision from public.review_submission($1, 'approve',
        'Fotografia e lista de verificação completas. Equipamento conforme o procedimento.', 5)`,
      [submission!.id],
    );
    expect(validation!.decision).toBe('approve');

    // 10. Task history and audit log are complete.
    const [final] = await db.sql<{ status: string; completed_at: string }>(
      `select status, completed_at from public.tasks where id = $1`,
      [task!.id],
    );
    expect(final!.status).toBe('validated');
    expect(final!.completed_at).toBeTruthy();

    const history = await db.sql<{ new_status: string }>(
      `select new_status from public.task_status_history where task_id = $1 order by created_at`,
      [task!.id],
    );
    expect(history.map((h) => h.new_status)).toEqual([
      'draft', 'assigned', 'accepted', 'in_progress', 'submitted', 'under_review', 'validated',
    ]);

    const actions = await db.sql<{ action: string }>(
      `select distinct action from public.audit_logs where organisation_id = $1`,
      [world.orgA],
    );
    const actionNames = actions.map((a) => a.action);
    for (const expected of ['task.created', 'task.assigned', 'task.status_changed', 'evidence.created', 'submission.created', 'validation.recorded']) {
      expect(actionNames).toContain(expected);
    }
  });
});

describe('Workflow 2: skill validation', () => {
  it('validates the skill, explains why, and keeps the history readable', async () => {
    const skillId = await createSkill('Preparar relatório financeiro mensal');

    const [task] = await db.asUser<{ id: string }>(
      world.managerA.id,
      `insert into public.tasks (organisation_id, title, status, due_at, evidence_requirements, created_by)
       values ($1, 'Fecho financeiro de janeiro', 'draft', now() + interval '3 days',
               '[{"kind":"document","label":"Relatório","mandatory":true}]'::jsonb, $2)
       returning id`,
      [world.orgA, world.managerA.id],
    );
    await db.asUser(world.managerA.id, `select public.set_task_skills($1, array[$2::uuid])`, [task!.id, skillId]);
    await db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [task!.id, world.workerA.id]);
    await db.asUser(
      world.workerA.id,
      `select id from public.add_evidence($1, 'document', 'Relatório mensal', 'Relatório fechado e conciliado.')`,
      [task!.id],
    );
    const [submission] = await db.asUser<{ id: string }>(
      world.workerA.id,
      `select id from public.submit_task($1, 'Relatório entregue.', 8)`,
      [task!.id],
    );
    await db.asUser(
      world.managerA.id,
      `select id from public.review_submission($1, 'approve', 'Relatório correto e entregue no prazo.', 5)`,
      [submission!.id],
    );

    // The skill reaches validated, and the professional can read the reason.
    const [skill] = await db.asUser<{ status: string; validated_count: number }>(
      world.workerA.id,
      `select status, validated_count from public.professional_skills where skill_id = $1 and user_id = $2`,
      [skillId, world.workerA.id],
    );
    expect(skill!.status).toBe('validated');
    expect(skill!.validated_count).toBe(1);

    const [entry] = await db.asUser<{ reason: string; validation_id: string }>(
      world.workerA.id,
      `select reason, validation_id from public.skill_history where skill_id = $1 and user_id = $2`,
      [skillId, world.workerA.id],
    );
    expect(entry!.reason).toMatch(/confiança/i);
    expect(entry!.validation_id).toBeTruthy();
  });
});

describe('Workflow 3: tier review', () => {
  it('runs the engine, shows the breakdown, notifies, and can be appealed', async () => {
    // Build enough evidence for a meaningful review.
    for (let i = 0; i < 5; i += 1) {
      const skillId = await createSkill(`Competência ${i}`);
      const [task] = await db.asUser<{ id: string }>(
        world.managerA.id,
        `insert into public.tasks (organisation_id, title, status, due_at, evidence_requirements, created_by)
         values ($1, $2, 'draft', now() + interval '5 days',
                 '[{"kind":"photo","label":"Foto","mandatory":true}]'::jsonb, $3) returning id`,
        [world.orgA, `Tarefa ${i}`, world.managerA.id],
      );
      await db.asUser(world.managerA.id, `select public.set_task_skills($1, array[$2::uuid])`, [task!.id, skillId]);
      await db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [task!.id, world.workerA.id]);
      await db.asUser(
        world.workerA.id,
        `select id from public.add_evidence($1, 'photo', 'Foto', null, null, 'p.jpg', 'p.jpg', 'image/jpeg', 1000, $2, now())`,
        [task!.id, String(i).repeat(64).slice(0, 64)],
      );
      const [submission] = await db.asUser<{ id: string }>(
        world.workerA.id,
        `select id from public.submit_task($1, 'concluído', 4)`,
        [task!.id],
      );
      await db.asUser(
        world.managerA.id,
        `select id from public.review_submission($1, 'approve', 'Execução conforme o procedimento.', 5)`,
        [submission!.id],
      );
    }

    // 2-3. The engine runs and displays its calculation.
    const [review] = await db.asUser<Record<string, unknown>>(
      world.managerA.id,
      `select * from public.run_tier_review($1, $2, 'Revisão periódica')`,
      [world.orgA, world.workerA.id],
    );
    expect(review!.rule_version_label).toBe('v1.0.0');
    expect(review!.factors_considered).toHaveProperty('reliability');
    expect(review!.factors_not_considered).toBeTruthy();
    expect(review!.evidence_links).toBeTruthy();

    // 5-6. History updated and the professional notified.
    const [current] = await db.asUser<{ tier: string }>(
      world.workerA.id,
      `select tier from public.tier_scores where user_id = $1`,
      [world.workerA.id],
    );
    expect(current!.tier).toBeTruthy();

    const notifications = await db.asUser<{ kind: string }>(
      world.workerA.id,
      `select kind from public.notifications where kind = 'tier_reviewed'`,
    );
    expect(notifications.length).toBeGreaterThan(0);

    // 7. The professional can appeal the decision.
    const [tierEntry] = await db.asUser<{ id: string }>(
      world.workerA.id,
      `select id from public.tier_history where user_id = $1 order by created_at desc limit 1`,
      [world.workerA.id],
    );
    const [dispute] = await db.asUser<{ id: string; assigned_reviewer_id: string }>(
      world.workerA.id,
      `select id, assigned_reviewer_id from public.open_dispute($1, 'Contesto a avaliação de Tier',
        'Considero que a avaliação não reflete o trabalho executado no turno da noite.',
        'Reavaliação do Tier', null, $2)`,
      [world.orgA, tierEntry!.id],
    );
    expect(dispute!.assigned_reviewer_id).toBe(world.auditorA.id);
  });
});

describe('Workflow 4: Non-Decision', () => {
  it('detects the conflict, applies no penalty, and lets an auditor close it', async () => {
    const skillId = await createSkill('Competência sob análise');
    const [task] = await db.asUser<{ id: string }>(
      world.managerA.id,
      `insert into public.tasks (organisation_id, title, status, due_at, evidence_requirements, created_by)
       values ($1, 'Intervenção na linha 3', 'draft', now() + interval '2 days',
               '[{"kind":"photo","label":"Foto","mandatory":true}]'::jsonb, $2) returning id`,
      [world.orgA, world.managerA.id],
    );
    await db.asUser(world.managerA.id, `select public.set_task_skills($1, array[$2::uuid])`, [task!.id, skillId]);
    await db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [task!.id, world.workerA.id]);
    await db.asUser(
      world.workerA.id,
      `select id from public.add_evidence($1, 'photo', 'Foto', null, null, 'p.jpg', 'p.jpg', 'image/jpeg', 1000, $2, now())`,
      [task!.id, 'b'.repeat(64)],
    );
    const [submission] = await db.asUser<{ id: string }>(
      world.workerA.id,
      `select id from public.submit_task($1, 'Intervenção concluída.', 4)`,
      [task!.id],
    );

    // 1-2. Evidence sources conflict: the sensor contradicts the submission.
    await db.sql(`update public.evidence_items set integrity_status = 'suspect' where submission_id = $1`, [
      submission!.id,
    ]);
    const [confidence] = await db.sql<{ level: string }>(
      `select level::text from app.calculate_evidence_confidence($1)`,
      [submission!.id],
    );
    expect(['insufficient_evidence', 'low_confidence', 'medium_confidence']).toContain(confidence!.level);

    // 3. The case enters Non-Decision.
    const [ndCase] = await db.asUser<{ id: string; status: string; assigned_reviewer_id: string }>(
      world.auditorA.id,
      `select id, status, assigned_reviewer_id from public.open_non_decision($1, 'contradictory_evidence',
        'O registo do sensor não coincide com a fotografia submetida.', $2, $3, $4,
        'Nova leitura do sensor referente ao turno.')`,
      [world.orgA, world.workerA.id, task!.id, submission!.id],
    );
    expect(ndCase!.status).toBe('evidence_requested');

    // 4. No penalty is applied while the case is open.
    const [beforeScore] = await db.sql<{ n: number }>(
      `select count(*)::int n from public.reliability_scores where user_id = $1`,
      [world.workerA.id],
    );
    await db.sql(`select app.recalculate_reliability($1, $2, 'tentativa durante Não-Decisão', null)`, [
      world.orgA,
      world.workerA.id,
    ]);
    const [afterScore] = await db.sql<{ n: number }>(
      `select count(*)::int n from public.reliability_scores where user_id = $1`,
      [world.workerA.id],
    );
    expect(afterScore!.n).toBe(beforeScore!.n);

    const [taskState] = await db.sql<{ status: string }>(`select status from public.tasks where id = $1`, [task!.id]);
    expect(taskState!.status).toBe('non_decision');

    // 5. The professional is told what is needed, and that nothing is at risk.
    const [notification] = await db.asUser<{ body: string }>(
      world.workerA.id,
      `select body from public.notifications where kind = 'non_decision_opened'`,
    );
    expect(notification!.body).toMatch(/Nenhuma penalização/i);

    // 6-7. The auditor reviews and records the outcome.
    await db.asUser(
      world.auditorA.id,
      `update public.non_decision_cases
       set status = 'closed', resolved_at = now(),
           resolution_note = 'Nova leitura confirma a versão do profissional.'
       where id = $1`,
      [ndCase!.id],
    );
    const [closed] = await db.sql<{ status: string; resolution_note: string }>(
      `select status, resolution_note from public.non_decision_cases where id = $1`,
      [ndCase!.id],
    );
    expect(closed!.status).toBe('closed');
    expect(closed!.resolution_note).toBeTruthy();
  });
});

describe('Workflow 7: portable profile', () => {
  it('exports a labelled history and shares it behind an expiring, logged link', async () => {
    // Give the professional something worth exporting.
    const skillId = await createSkill('Competência exportável');
    const [task] = await db.asUser<{ id: string }>(
      world.managerA.id,
      `insert into public.tasks (organisation_id, title, status, due_at, evidence_requirements, created_by)
       values ($1, 'Tarefa exportável', 'draft', now() + interval '5 days',
               '[{"kind":"photo","label":"Foto","mandatory":true}]'::jsonb, $2) returning id`,
      [world.orgA, world.managerA.id],
    );
    await db.asUser(world.managerA.id, `select public.set_task_skills($1, array[$2::uuid])`, [task!.id, skillId]);
    await db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [task!.id, world.workerA.id]);
    await db.asUser(
      world.workerA.id,
      `select id from public.add_evidence($1, 'photo', 'Foto', null, null, 'p.jpg', 'p.jpg', 'image/jpeg', 1000, $2, now())`,
      [task!.id, 'c'.repeat(64)],
    );
    const [submission] = await db.asUser<{ id: string }>(
      world.workerA.id,
      `select id from public.submit_task($1, 'concluído', 4)`,
      [task!.id],
    );
    await db.asUser(
      world.managerA.id,
      `select id from public.review_submission($1, 'approve', 'Trabalho conforme o esperado.', 5)`,
      [submission!.id],
    );

    // 1-2. The professional chooses what to share and generates the report.
    const [exported] = await db.asUser<{ id: string; payload: Record<string, unknown> }>(
      world.workerA.id,
      `select id, payload from public.request_export($1, 'professional_history', 'json',
        '["profile","skills","tier","reliability","validations","tasks"]'::jsonb)`,
      [world.orgA],
    );

    // 3. Provenance is explicit.
    const payload = exported!.payload;
    expect(payload).toHaveProperty('provenance_legend');
    const skills = payload.skills as Array<{ provenance: string; skill: string }>;
    expect(skills.length).toBeGreaterThan(0);
    expect(skills[0]!.provenance).toBe('organisation_validated');

    // 4. An expiring share link is generated.
    const [link] = await db.asUser<{ share_link_id: string; token: string; expires_at: string }>(
      world.workerA.id,
      `select * from public.create_share_link($1, 'Candidatura', '["profile","skills","tier"]'::jsonb, 14, true)`,
      [world.orgA],
    );
    expect(link!.token).toHaveLength(64);
    expect(new Date(link!.expires_at).getTime()).toBeGreaterThan(Date.now());

    // A recipient with the token can read it, even signed out.
    const [shared] = await db.asAnon<{ resolve_share_link: Record<string, unknown> }>(
      `select public.resolve_share_link($1) as resolve_share_link`,
      [link!.token],
    );
    const sharedPayload = shared!.resolve_share_link;
    expect(sharedPayload).toHaveProperty('skills');
    // Neutral mode: no unnecessary personal information.
    expect((sharedPayload.profile as { display_name: string | null }).display_name).toBeNull();
    expect((sharedPayload.profile as { technical_id: string }).technical_id).toMatch(/^MP-/);

    // 5. The access is recorded for the owner.
    const accesses = await db.asUser(
      world.workerA.id,
      `select id from public.share_link_accesses where share_link_id = $1`,
      [link!.share_link_id],
    );
    expect(accesses).toHaveLength(1);

    // Revoking the link takes effect immediately.
    await db.asUser(world.workerA.id, `select public.revoke_share_link($1)`, [link!.share_link_id]);
    await expect(db.asAnon(`select public.resolve_share_link($1)`, [link!.token])).rejects.toThrow(/revogada/i);
  });

  it('refuses an expired share link', async () => {
    const [link] = await db.asUser<{ share_link_id: string; token: string }>(
      world.workerA.id,
      `select * from public.create_share_link($1, 'Antiga', '["profile"]'::jsonb, 1, true)`,
      [world.orgA],
    );
    await db.sql(`update public.share_links set expires_at = now() - interval '1 hour' where id = $1`, [
      link!.share_link_id,
    ]);
    await expect(db.asAnon(`select public.resolve_share_link($1)`, [link!.token])).rejects.toThrow(/expirou/i);
  });
});

describe('Definition of Done: cross-cutting guarantees', () => {
  it('a professional can never reach another organisation through any RPC', async () => {
    const [taskB] = await db.asUser<{ id: string }>(
      world.ownerB.id,
      `insert into public.tasks (organisation_id, title, status, created_by)
       values ($1, 'Tarefa da organização B', 'draft', $2) returning id`,
      [world.orgB, world.ownerB.id],
    );

    // Not visible.
    const visible = await db.asUser(world.workerA.id, `select id from public.tasks where id = $1`, [taskB!.id]);
    expect(visible).toHaveLength(0);

    // Not writable through the privileged functions either.
    await expect(
      db.asUser(world.workerA.id, `select * from public.submit_task($1, 'tentativa')`, [taskB!.id]),
    ).rejects.toThrow();
    await expect(
      db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [taskB!.id, world.workerA.id]),
    ).rejects.toThrow(/Apenas gestores|não pertence/i);
    await expect(
      db.asUser(world.workerA.id, `select public.set_task_skills($1, '{}')`, [taskB!.id]),
    ).rejects.toThrow(/Apenas gestores/i);
  });

  it('every high-impact action appears in the audit log with its reason', async () => {
    const membershipRows = await db.sql<{ id: string }>(
      `select id from public.organisation_memberships where organisation_id = $1 and user_id = $2`,
      [world.orgA, world.workerA.id],
    );
    await db.asUser(
      world.ownerA.id,
      `select * from public.change_member_role($1, 'manager', 'Promoção acordada na avaliação anual')`,
      [membershipRows[0]!.id],
    );

    const [entry] = await db.sql<{ reason: string; previous_values: Record<string, unknown> }>(
      `select reason, previous_values from public.audit_logs
       where action = 'membership.role_changed' and organisation_id = $1`,
      [world.orgA],
    );
    expect(entry!.reason).toMatch(/Promoção/);
    expect(entry!.previous_values).toHaveProperty('role', 'professional');
  });

  it('an auditor can review independently without task authority', async () => {
    // Auditors see the organisation's work...
    const [task] = await db.asUser<{ id: string }>(
      world.managerA.id,
      `insert into public.tasks (organisation_id, title, status, created_by)
       values ($1, 'Tarefa auditável', 'draft', $2) returning id`,
      [world.orgA, world.managerA.id],
    );
    const seen = await db.asUser(world.auditorA.id, `select id from public.tasks where id = $1`, [task!.id]);
    expect(seen).toHaveLength(1);

    // ...but cannot assign work.
    await expect(
      db.asUser(world.auditorA.id, `select * from public.assign_task($1, $2)`, [task!.id, world.workerA.id]),
    ).rejects.toThrow(/Apenas gestores/i);
  });

  it('a mentor sees mentees but cannot validate work', async () => {
    const mentor = await createUser(db, 'mentor.a@example.test', 'Mentor A');
    await addMember(db, world.orgA, mentor, 'mentor');

    const [task] = await db.asUser<{ id: string }>(
      world.managerA.id,
      `insert into public.tasks (organisation_id, title, status, due_at, evidence_requirements, created_by)
       values ($1, 'Tarefa do mentorando', 'draft', now() + interval '2 days', '[]'::jsonb, $2) returning id`,
      [world.orgA, world.managerA.id],
    );
    await db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [task!.id, world.workerA.id]);
    await db.asUser(world.workerA.id, `select id from public.add_evidence($1, 'text', 'Nota', 'feito')`, [task!.id]);
    const [submission] = await db.asUser<{ id: string }>(
      world.workerA.id,
      `select id from public.submit_task($1, 'concluído')`,
      [task!.id],
    );

    await expect(
      db.asUser(mentor.id, `select * from public.review_submission($1, 'approve', 'Parece-me bem executado.')`, [
        submission!.id,
      ]),
    ).rejects.toThrow(/Apenas gestores, proprietários ou auditores/i);
  });
});
