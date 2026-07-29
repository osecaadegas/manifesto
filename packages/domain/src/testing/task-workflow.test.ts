/**
 * Workflow 1 (task execution), Workflow 5 (workload protection) and the
 * evidence lifecycle, tested end to end against the real schema.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from './test-database.js';
import { buildTwoOrgWorld, type TwoOrgWorld } from './fixtures.js';

let db: TestDatabase;
let world: TwoOrgWorld;

const createTask = async (
  overrides: { title?: string; estimatedHours?: number; dueAt?: string; requirements?: unknown } = {},
): Promise<string> => {
  const rows = await db.asUser<{ id: string }>(
    world.managerA.id,
    `insert into public.tasks
       (organisation_id, title, description, status, estimated_hours, due_at, evidence_requirements, created_by)
     values ($1, $2, 'Descrição da tarefa', 'draft', $3, $4, $5::jsonb, $6)
     returning id`,
    [
      world.orgA,
      overrides.title ?? 'Inspeção de equipamento',
      overrides.estimatedHours ?? 8,
      overrides.dueAt ?? new Date(Date.now() + 7 * 864e5).toISOString(),
      JSON.stringify(overrides.requirements ?? [{ kind: 'photo', label: 'Foto do equipamento', mandatory: true }]),
      world.managerA.id,
    ],
  );
  return rows[0]!.id;
};

beforeAll(async () => {
  db = await createTestDatabase();
  world = await buildTwoOrgWorld(db);
});

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  // Reset the workload ledger so thresholds are deterministic per test.
  await db.sql(`delete from public.workload_entries where organisation_id = $1`, [world.orgA]);
});

describe('workflow 1 - task execution', () => {
  it('runs from creation to validation-ready submission', async () => {
    const taskId = await createTask();

    // A task starts as a draft and is invisible to the worker.
    const beforeAssign = await db.asUser(world.workerA.id, `select id from public.tasks where id = $1`, [taskId]);
    expect(beforeAssign).toHaveLength(0);

    // Manager associates a Skill Atómica.
    const [skill] = await db.asUser<{ id: string }>(
      world.managerA.id,
      `insert into public.skills (organisation_id, name, description, scope, difficulty)
       values ($1, 'Inspecionar equipamento industrial', 'Verificação completa', 'organisation', 3)
       returning id`,
      [world.orgA],
    );
    await db.asUser(
      world.managerA.id,
      `insert into public.task_skills (organisation_id, task_id, skill_id) values ($1, $2, $3)`,
      [world.orgA, taskId, skill!.id],
    );

    // Assign.
    const [assignment] = await db.asUser<{ workload_level: string }>(
      world.managerA.id,
      `select * from public.assign_task($1, $2)`,
      [taskId, world.workerA.id],
    );
    expect(assignment!.workload_level).toBe('info');

    // The worker now sees the task and is notified.
    const visible = await db.asUser(world.workerA.id, `select status from public.tasks where id = $1`, [taskId]);
    expect(visible).toHaveLength(1);
    expect(visible[0]!.status).toBe('assigned');

    const notifications = await db.asUser(
      world.workerA.id,
      `select kind from public.notifications where entity_id = $1`,
      [taskId],
    );
    expect(notifications[0]!.kind).toBe('task_assigned');

    // Accept and progress.
    await db.asUser(world.workerA.id, `select * from public.accept_task($1)`, [taskId]);
    await db.asUser(world.workerA.id, `select * from public.update_task_progress($1, 40)`, [taskId]);
    const [progressed] = await db.asUser<{ status: string; progress_percent: number }>(
      world.workerA.id,
      `select status, progress_percent from public.tasks where id = $1`,
      [taskId],
    );
    expect(progressed!.status).toBe('in_progress');
    expect(progressed!.progress_percent).toBe(40);

    // Attach evidence and submit.
    await db.asUser(
      world.workerA.id,
      `select * from public.add_evidence($1, 'photo', 'Foto do equipamento', null, null,
         'org/task/photo.jpg', 'photo.jpg', 'image/jpeg', 120000, $2, now())`,
      [taskId, 'a'.repeat(64)],
    );
    const [submission] = await db.asUser<{ id: string; attempt_number: number; confidence: string }>(
      world.workerA.id,
      `select * from public.submit_task($1, 'Inspeção concluída', 7.5)`,
      [taskId],
    );
    expect(submission!.attempt_number).toBe(1);

    const [task] = await db.sql(`select status from public.tasks where id = $1`, [taskId]);
    expect(task!.status).toBe('submitted');

    // History and audit both recorded the journey.
    const history = await db.sql(
      `select new_status from public.task_status_history where task_id = $1 order by created_at`,
      [taskId],
    );
    expect(history.map((h) => h.new_status)).toEqual([
      'draft',
      'assigned',
      'accepted',
      'in_progress',
      'submitted',
    ]);

    const audit = await db.sql(
      `select action from public.audit_logs where entity_id = $1 order by created_at`,
      [taskId],
    );
    expect(audit.map((a) => a.action)).toContain('task.assigned');
    expect(audit.map((a) => a.action)).toContain('task.status_changed');
  });

  it('refuses an invalid status transition', async () => {
    const taskId = await createTask({ title: 'Transição inválida' });
    await expect(
      db.sql(`update public.tasks set status = 'validated' where id = $1`, [taskId]),
    ).rejects.toThrow(/Transição de estado inválida/i);
  });

  it('does not let a worker submit a task that is not theirs', async () => {
    const taskId = await createTask({ title: 'Tarefa de outra pessoa' });
    await db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [taskId, world.workerA.id]);
    await expect(
      db.asUser(world.workerB.id, `select * from public.submit_task($1, 'tentativa')`, [taskId]),
    ).rejects.toThrow(/atribuída/i);
  });

  it('keeps manager notes out of the professional view', async () => {
    const taskId = await createTask({ title: 'Com notas privadas' });
    await db.sql(`update public.tasks set manager_notes = 'Avaliar para promoção' where id = $1`, [taskId]);
    await db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [taskId, world.workerA.id]);

    await expect(
      db.asUser(world.workerA.id, `select manager_notes from public.tasks where id = $1`, [taskId]),
    ).rejects.toThrow(/permission denied/i);

    const asManager = await db.asUser<{ manager_notes: string }>(
      world.managerA.id,
      `select manager_notes from public.tasks_management where id = $1`,
      [taskId],
    );
    expect(asManager[0]!.manager_notes).toBe('Avaliar para promoção');

    const asWorkerView = await db.asUser(
      world.workerA.id,
      `select id from public.tasks_management where id = $1`,
      [taskId],
    );
    expect(asWorkerView).toHaveLength(0);
  });

  it('records every deadline change for manager accuracy metrics', async () => {
    const taskId = await createTask({ title: 'Prazo alterado' });
    await db.asUser(
      world.managerA.id,
      `update public.tasks set due_at = now() + interval '20 days' where id = $1`,
      [taskId],
    );
    const changes = await db.sql(
      `select count(*)::int c from public.audit_logs
       where entity_id = $1 and action = 'task.deadline_changed'`,
      [taskId],
    );
    expect(changes[0]!.c).toBe(1);
  });
});

describe('evidence lifecycle', () => {
  it('preserves the original when a correction adds a version', async () => {
    const taskId = await createTask({ title: 'Evidência versionada' });
    await db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [taskId, world.workerA.id]);

    const [item] = await db.asUser<{ id: string }>(
      world.workerA.id,
      `select id from public.add_evidence($1, 'document', 'Relatório', 'versão original')`,
      [taskId],
    );

    await db.asUser(
      world.workerA.id,
      `select id from public.add_evidence($1, 'document', 'Relatório', 'versão corrigida', null, null, null, null,
         null, null, null, $2, 'Corrigido após pedido do gestor')`,
      [taskId, item!.id],
    );

    const versions = await db.sql(
      `select version_number, content_text from public.evidence_versions
       where evidence_item_id = $1 order by version_number`,
      [item!.id],
    );
    expect(versions).toHaveLength(2);
    expect(versions[0]!.content_text).toBe('versão original');
    expect(versions[1]!.content_text).toBe('versão corrigida');

    const [current] = await db.sql(`select current_version from public.evidence_items where id = $1`, [item!.id]);
    expect(current!.current_version).toBe(2);
  });

  it('never allows an evidence version to be edited or deleted', async () => {
    const taskId = await createTask({ title: 'Evidência imutável' });
    await db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [taskId, world.workerA.id]);
    await db.asUser(world.workerA.id, `select id from public.add_evidence($1, 'text', 'Nota', 'conteúdo')`, [taskId]);

    await expect(db.sql(`update public.evidence_versions set content_text = 'alterado'`)).rejects.toThrow(
      /append-only/i,
    );
    await expect(db.sql(`delete from public.evidence_versions`)).rejects.toThrow(/append-only/i);
  });

  it('refuses to delete evidence that supports a decision', async () => {
    const taskId = await createTask({ title: 'Evidência bloqueada' });
    await db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [taskId, world.workerA.id]);
    const [item] = await db.asUser<{ id: string }>(
      world.workerA.id,
      `select id from public.add_evidence($1, 'text', 'Nota', 'conteúdo')`,
      [taskId],
    );
    await db.sql(`update public.evidence_items set is_locked = true where id = $1`, [item!.id]);

    await expect(
      db.asUser(world.workerA.id, `delete from public.evidence_items where id = $1`, [item!.id]),
    ).rejects.toThrow(/não pode ser eliminada/i);
  });

  it('rejects files above the size limit', async () => {
    const taskId = await createTask({ title: 'Ficheiro grande' });
    await db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [taskId, world.workerA.id]);
    await expect(
      db.asUser(
        world.workerA.id,
        `select id from public.add_evidence($1, 'video', 'Vídeo', null, null, 'p.mp4', 'p.mp4', 'video/mp4', 60000000)`,
        [taskId],
      ),
    ).rejects.toThrow(/50 MB/i);
  });
});

describe('evidence convergence and confidence', () => {
  it('reports insufficient evidence when nothing was provided', async () => {
    const taskId = await createTask({ title: 'Sem evidências' });
    await db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [taskId, world.workerA.id]);
    const [submission] = await db.asUser<{ id: string; confidence: string }>(
      world.workerA.id,
      `select * from public.submit_task($1, 'sem evidências')`,
      [taskId],
    );
    expect(submission!.confidence).toBe('insufficient_evidence');
  });

  it('raises confidence as independent sources converge', async () => {
    const taskId = await createTask({
      title: 'Convergência',
      requirements: [{ kind: 'photo', label: 'Foto', mandatory: true }],
    });
    await db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [taskId, world.workerA.id]);

    await db.asUser(
      world.workerA.id,
      `select id from public.add_evidence($1, 'photo', 'Foto', null, null, 'p.jpg', 'p.jpg', 'image/jpeg', 1000, $2, now())`,
      [taskId, 'b'.repeat(64)],
    );
    const [single] = await db.asUser<{ id: string; confidence: string }>(
      world.workerA.id,
      `select * from public.submit_task($1, 'apenas a minha evidência')`,
      [taskId],
    );
    const singleLevel = single!.confidence;

    // An independent auditor and a sensor corroborate the same submission.
    await db.asUser(
      world.auditorA.id,
      `select id from public.add_evidence($1, 'document', 'Verificação independente', 'confirmado',
         null, null, null, null, null, null, now(), null, null, 'independent_auditor')`,
      [taskId],
    );
    await db.asUser(
      world.managerA.id,
      `select id from public.add_evidence($1, 'measurement', 'Leitura do sensor', null, '{"value": 42}'::jsonb,
         null, null, null, null, null, now(), null, null, 'sensor_device')`,
      [taskId],
    );

    const [after] = await db.sql<Record<string, unknown>>(
      `select level::text, score, breakdown from app.calculate_evidence_confidence($1)`,
      [single!.id],
    );

    const order = ['insufficient_evidence', 'low_confidence', 'medium_confidence', 'high_confidence', 'verified'];
    expect(order.indexOf(after!.level as string)).toBeGreaterThan(order.indexOf(singleLevel));

    // The breakdown must always be explainable.
    const breakdown = after!.breakdown as Record<string, unknown>;
    expect(breakdown.independent_sources).toBeGreaterThanOrEqual(2);
    expect(breakdown).toHaveProperty('weights');
    expect(breakdown).toHaveProperty('note');
  });

  it('caps confidence when evidence is in conflict', async () => {
    const taskId = await createTask({ title: 'Evidência em conflito' });
    await db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [taskId, world.workerA.id]);
    await db.asUser(
      world.workerA.id,
      `select id from public.add_evidence($1, 'photo', 'Foto', null, null, 'p.jpg', 'p.jpg', 'image/jpeg', 1000, $2, now())`,
      [taskId, 'c'.repeat(64)],
    );
    const [submission] = await db.asUser<{ id: string }>(
      world.workerA.id,
      `select * from public.submit_task($1, 'com conflito')`,
      [taskId],
    );
    await db.sql(
      `update public.evidence_items set integrity_status = 'suspect' where submission_id = $1`,
      [submission!.id],
    );

    const [result] = await db.sql<Record<string, unknown>>(
      `select level::text, score from app.calculate_evidence_confidence($1)`,
      [submission!.id],
    );
    expect(Number(result!.score)).toBeLessThanOrEqual(0.45);
    expect(['insufficient_evidence', 'low_confidence', 'medium_confidence']).toContain(result!.level);
  });
});

describe('workflow 5 - workload protection', () => {
  const loadHours = async (hours: number) => {
    await db.sql(
      `insert into public.workload_entries (organisation_id, user_id, entry_date, worked_hours, source)
       values ($1, $2, date_trunc('month', current_date)::date, $3, 'import')`,
      [world.orgA, world.workerA.id, hours],
    );
  };

  it('allows assignment below the warning threshold', async () => {
    await loadHours(100);
    const taskId = await createTask({ title: 'Carga normal', estimatedHours: 10 });
    const [result] = await db.asUser<{ workload_level: string }>(
      world.managerA.id,
      `select * from public.assign_task($1, $2)`,
      [taskId, world.workerA.id],
    );
    expect(result!.workload_level).toBe('info');
  });

  it('warns but still assigns above the warning threshold', async () => {
    await loadHours(175);
    const taskId = await createTask({ title: 'Carga de aviso', estimatedHours: 10 });
    const [result] = await db.asUser<{ workload_level: string; workload_message: string }>(
      world.managerA.id,
      `select * from public.assign_task($1, $2)`,
      [taskId, world.workerA.id],
    );
    expect(result!.workload_level).toBe('warning');
    expect(result!.workload_message).toMatch(/aviso/i);

    const alerts = await db.sql(
      `select level from public.workload_alerts where user_id = $1 and attempted_task_id = $2`,
      [world.workerA.id, taskId],
    );
    expect(alerts[0]!.level).toBe('warning');
  });

  it('blocks assignment above the block threshold and records the attempt', async () => {
    await loadHours(215);
    const taskId = await createTask({ title: 'Carga bloqueada', estimatedHours: 10 });

    // The refusal is returned rather than raised, so that the alert and the
    // audit entry recording the attempt survive (a raise would roll them back).
    const [refusal] = await db.asUser<{ assignment_id: string | null; workload_level: string; workload_message: string }>(
      world.managerA.id,
      `select * from public.assign_task($1, $2)`,
      [taskId, world.workerA.id],
    );
    expect(refusal!.assignment_id).toBeNull();
    expect(refusal!.workload_level).toBe('blocking');
    expect(refusal!.workload_message).toMatch(/bloqueada/i);

    // The refused attempt is still recorded, for both the alert and the audit trail.
    const alerts = await db.sql(
      `select level from public.workload_alerts where attempted_task_id = $1 and level = 'blocking'`,
      [taskId],
    );
    expect(alerts).toHaveLength(1);

    const audit = await db.sql(
      `select action from public.audit_logs where action = 'workload.assignment_blocked' and entity_id = $1`,
      [taskId],
    );
    expect(audit).toHaveLength(1);

    const assignments = await db.sql(`select id from public.task_assignments where task_id = $1`, [taskId]);
    expect(assignments).toHaveLength(0);
  });

  it('allows an override only with a written justification, and audits it', async () => {
    await loadHours(215);
    const taskId = await createTask({ title: 'Exceção autorizada', estimatedHours: 10 });

    await expect(
      db.asUser(world.managerA.id, `select * from public.assign_task($1, $2, true, 'urgente')`, [
        taskId,
        world.workerA.id,
      ]),
    ).rejects.toThrow(/pelo menos 20 caracteres/i);

    const [result] = await db.asUser<{ override_id: string }>(
      world.managerA.id,
      `select * from public.assign_task($1, $2, true,
         'Paragem de linha não planeada: substituição urgente acordada com o profissional.', true)`,
      [taskId, world.workerA.id],
    );
    expect(result!.override_id).toBeTruthy();

    const [override] = await db.sql<Record<string, unknown>>(
      `select justification, is_emergency from public.workload_overrides where id = $1`,
      [result!.override_id],
    );
    expect(override!.is_emergency).toBe(true);

    const audit = await db.sql(
      `select reason from public.audit_logs where action = 'workload.override_authorised' and entity_id = $1`,
      [result!.override_id],
    );
    expect(audit).toHaveLength(1);

    // An override record is immutable.
    await expect(
      db.sql(`update public.workload_overrides set justification = 'alterado' where id = $1`, [result!.override_id]),
    ).rejects.toThrow(/append-only/i);
  });

  it('honours a personal limit above the organisation default', async () => {
    await loadHours(120);
    await db.asUser(
      world.ownerA.id,
      `insert into public.workload_limits (organisation_id, user_id, warning_hours, critical_hours, block_hours, reason)
       values ($1, $2, 60, 70, 80, 'Contrato a tempo parcial')`,
      [world.orgA, world.workerA.id],
    );

    const taskId = await createTask({ title: 'Tempo parcial', estimatedHours: 5 });
    const [refusal] = await db.asUser<{ assignment_id: string | null; workload_level: string }>(
      world.managerA.id,
      `select * from public.assign_task($1, $2)`,
      [taskId, world.workerA.id],
    );
    expect(refusal!.assignment_id).toBeNull();
    expect(refusal!.workload_level).toBe('blocking');

    await db.sql(`delete from public.workload_limits where organisation_id = $1 and user_id = $2`, [
      world.orgA,
      world.workerA.id,
    ]);
  });

  it('excludes other organisations unless the user consents', async () => {
    await db.sql(
      `insert into public.workload_entries (organisation_id, user_id, entry_date, worked_hours, source)
       values ($1, $2, date_trunc('month', current_date)::date, 50, 'import')`,
      [world.orgB, world.workerA.id],
    );
    await db.sql(
      `insert into public.workload_entries (organisation_id, user_id, entry_date, worked_hours, source)
       values ($1, $2, date_trunc('month', current_date)::date, 100, 'import')`,
      [world.orgA, world.workerA.id],
    );

    const [withoutConsent] = await db.sql<Record<string, unknown>>(
      `select total_hours, cross_org_hours from app.workload_snapshot($1, $2)`,
      [world.orgA, world.workerA.id],
    );
    expect(Number(withoutConsent!.cross_org_hours)).toBe(0);
    expect(Number(withoutConsent!.total_hours)).toBe(100);

    await db.sql(`update public.profiles set cross_org_workload_consent = true where id = $1`, [world.workerA.id]);
    const [withConsent] = await db.sql<Record<string, unknown>>(
      `select total_hours, cross_org_hours from app.workload_snapshot($1, $2)`,
      [world.orgA, world.workerA.id],
    );
    expect(Number(withConsent!.cross_org_hours)).toBe(50);
    expect(Number(withConsent!.total_hours)).toBe(150);

    await db.sql(`update public.profiles set cross_org_workload_consent = false where id = $1`, [world.workerA.id]);
    await db.sql(`delete from public.workload_entries where organisation_id = $1`, [world.orgB]);
  });

  it('does not let a manager assign work to someone outside the organisation', async () => {
    const taskId = await createTask({ title: 'Fora da organização' });
    await expect(
      db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [taskId, world.workerB.id]),
    ).rejects.toThrow(/não pertence/i);
  });

  it('does not let a professional assign tasks', async () => {
    const taskId = await createTask({ title: 'Sem permissão' });
    await expect(
      db.asUser(world.workerA.id, `select * from public.assign_task($1, $2)`, [taskId, world.workerA.id]),
    ).rejects.toThrow(/Apenas gestores/i);
  });
});
