/**
 * Phase 3 contract tests: validation workflow, reliability, Tier engine,
 * Non-Decision (Workflow 4) and appeals (Workflow 6).
 *
 * These encode the Manifesto safety rules. A failure here means the
 * platform can punish somebody it should not.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from './test-database.js';
import { buildTwoOrgWorld, createUser, type TestUser, type TwoOrgWorld } from './fixtures.js';

let db: TestDatabase;
let world: TwoOrgWorld;

beforeEach(async () => {
  db = await createTestDatabase();
  world = await buildTwoOrgWorld(db);
});

afterEach(async () => {
  await db?.close();
});

/** Creates a task, assigns it, submits it with evidence. Returns ids. */
async function runTaskToSubmission(options: {
  title?: string;
  worker?: TestUser;
  skillId?: string;
  riskLevel?: 'low' | 'medium' | 'high' | 'critical';
  onTime?: boolean;
} = {}): Promise<{ taskId: string; submissionId: string }> {
  const worker = options.worker ?? world.workerA;
  const due = options.onTime === false ? new Date(Date.now() - 864e5) : new Date(Date.now() + 7 * 864e5);

  const [task] = await db.asUser<{ id: string }>(
    world.managerA.id,
    `insert into public.tasks
       (organisation_id, title, description, status, estimated_hours, due_at, risk_level,
        evidence_requirements, created_by)
     values ($1, $2, 'desc', 'draft', 4, $3, $4::app.risk_level,
             '[{"kind":"photo","label":"Foto","mandatory":true}]'::jsonb, $5)
     returning id`,
    [world.orgA, options.title ?? 'Tarefa', due.toISOString(), options.riskLevel ?? 'low', world.managerA.id],
  );
  const taskId = task!.id;

  if (options.skillId) {
    await db.asUser(
      world.managerA.id,
      `insert into public.task_skills (organisation_id, task_id, skill_id) values ($1, $2, $3)`,
      [world.orgA, taskId, options.skillId],
    );
  }

  await db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [taskId, worker.id]);
  await db.asUser(worker.id, `select * from public.accept_task($1)`, [taskId]);
  await db.asUser(
    worker.id,
    `select id from public.add_evidence($1, 'photo', 'Foto', null, null, 'p.jpg', 'p.jpg', 'image/jpeg', 1000, $2, now())`,
    [taskId, 'd'.repeat(64)],
  );
  const [submission] = await db.asUser<{ id: string }>(
    worker.id,
    `select id from public.submit_task($1, 'concluído', 4)`,
    [taskId],
  );

  return { taskId, submissionId: submission!.id };
}

async function createSkill(name: string, requiredValidations = 1): Promise<string> {
  const [skill] = await db.asUser<{ id: string }>(
    world.managerA.id,
    `insert into public.skills (organisation_id, name, description, scope, difficulty, required_validations)
     values ($1, $2, 'desc', 'organisation', 3, $3) returning id`,
    [world.orgA, name, requiredValidations],
  );
  return skill!.id;
}

describe('validation workflow', () => {
  it('records an explainable decision and validates the task', async () => {
    const { taskId, submissionId } = await runTaskToSubmission();

    const [validation] = await db.asUser<Record<string, unknown>>(
      world.managerA.id,
      `select * from public.review_submission($1, 'approve', 'Trabalho conforme o procedimento.', 4)`,
      [submissionId],
    );
    expect(validation!.decision).toBe('approve');
    expect(validation!.confidence).toBeTruthy();
    expect(validation!.explanation).toBeTruthy();

    const [task] = await db.sql(`select status from public.tasks where id = $1`, [taskId]);
    expect(task!.status).toBe('validated');
  });

  it('refuses a decision without an explanation', async () => {
    const { submissionId } = await runTaskToSubmission();
    await expect(
      db.asUser(world.managerA.id, `select * from public.review_submission($1, 'approve', 'ok')`, [submissionId]),
    ).rejects.toThrow(/pelo menos 10 caracteres/i);
  });

  it('never lets somebody validate their own submission', async () => {
    const { submissionId } = await runTaskToSubmission({ worker: world.managerA });
    await expect(
      db.asUser(world.managerA.id, `select * from public.review_submission($1, 'approve', 'Aprovo o meu trabalho')`, [
        submissionId,
      ]),
    ).rejects.toThrow(/própria submissão/i);
  });

  it('requires a reason when evidence is deliberately ignored', async () => {
    const { submissionId } = await runTaskToSubmission();
    const [item] = await db.sql<{ id: string }>(
      `select id from public.evidence_items where submission_id = $1`,
      [submissionId],
    );
    await expect(
      db.asUser(
        world.managerA.id,
        `select * from public.review_submission($1, 'approve', 'Aprovado na mesma', 4, '{}', array[$2::uuid])`,
        [submissionId, item!.id],
      ),
    ).rejects.toThrow(/porque é que a evidência foi ignorada/i);
  });

  it('locks the evidence that supports a decision', async () => {
    const { submissionId } = await runTaskToSubmission();
    await db.asUser(world.managerA.id, `select * from public.review_submission($1, 'approve', 'Conforme o procedimento.')`, [
      submissionId,
    ]);
    const [item] = await db.sql<{ id: string; is_locked: boolean }>(
      `select id, is_locked from public.evidence_items where submission_id = $1`,
      [submissionId],
    );
    expect(item!.is_locked).toBe(true);
    await expect(
      db.asUser(world.workerA.id, `delete from public.evidence_items where id = $1`, [item!.id]),
    ).rejects.toThrow(/não pode ser eliminada/i);
  });

  it('a validation record can never be edited or deleted', async () => {
    const { submissionId } = await runTaskToSubmission();
    const [validation] = await db.asUser<{ id: string }>(
      world.managerA.id,
      `select id from public.review_submission($1, 'approve', 'Conforme o esperado.')`,
      [submissionId],
    );
    await expect(
      db.sql(`update public.validations set decision = 'reject' where id = $1`, [validation!.id]),
    ).rejects.toThrow(/não pode ser alterada/i);
    await expect(db.sql(`delete from public.validations where id = $1`, [validation!.id])).rejects.toThrow(
      /append-only/i,
    );
  });

  it('requires a second, different reviewer for a high-impact decision', async () => {
    const { taskId, submissionId } = await runTaskToSubmission({ riskLevel: 'high' });

    const [validation] = await db.asUser<{ id: string; requires_second_reviewer: boolean; state: string }>(
      world.managerA.id,
      `select id, requires_second_reviewer, state
       from public.review_submission($1, 'approve', 'Trabalho de risco elevado verificado.', 4)`,
      [submissionId],
    );
    expect(validation!.requires_second_reviewer).toBe(true);
    expect(validation!.state).toBe('awaiting_second_reviewer');

    // Not final yet.
    const [pending] = await db.sql(`select status from public.tasks where id = $1`, [taskId]);
    expect(pending!.status).toBe('under_review');

    // The same reviewer cannot self-confirm.
    await expect(
      db.asUser(world.managerA.id, `select * from public.second_review($1, 'approve', 'Confirmo a minha decisão')`, [
        validation!.id,
      ]),
    ).rejects.toThrow(/outra pessoa/i);

    await db.asUser(world.auditorA.id, `select * from public.second_review($1, 'approve', 'Confirmo a avaliação.')`, [
      validation!.id,
    ]);
    const [final] = await db.sql(`select status from public.tasks where id = $1`, [taskId]);
    expect(final!.status).toBe('validated');
  });

  it('opens a Non-Decision when the two reviewers disagree', async () => {
    const { submissionId } = await runTaskToSubmission({ riskLevel: 'critical' });
    const [validation] = await db.asUser<{ id: string }>(
      world.managerA.id,
      `select id from public.review_submission($1, 'approve', 'Parece-me conforme.', 4)`,
      [submissionId],
    );
    await db.asUser(
      world.auditorA.id,
      `select * from public.second_review($1, 'request_correction', 'Faltam registos de calibração.')`,
      [validation!.id],
    );

    const cases = await db.sql(
      `select reason, status from public.non_decision_cases where organisation_id = $1`,
      [world.orgA],
    );
    expect(cases).toHaveLength(1);
    expect(cases[0]!.reason).toBe('contradictory_evidence');
  });
});

describe('workflow 4 - Non-Decision', () => {
  it('refuses a rejection that has no evidence to support it, and opens a case', async () => {
    // Submit with no evidence at all.
    const [task] = await db.asUser<{ id: string }>(
      world.managerA.id,
      `insert into public.tasks (organisation_id, title, status, due_at, evidence_requirements, created_by)
       values ($1, 'Sem evidência', 'draft', now() + interval '3 days',
               '[{"kind":"photo","label":"Foto","mandatory":true}]'::jsonb, $2)
       returning id`,
      [world.orgA, world.managerA.id],
    );
    await db.asUser(world.managerA.id, `select * from public.assign_task($1, $2)`, [task!.id, world.workerA.id]);
    const [submission] = await db.asUser<{ id: string }>(
      world.workerA.id,
      `select id from public.submit_task($1, 'nada a mostrar')`,
      [task!.id],
    );

    await expect(
      db.asUser(world.managerA.id, `select * from public.review_submission($1, 'reject', 'Não fez nada de útil.')`, [
        submission!.id,
      ]),
    ).rejects.toThrow(/Não-Decisão/i);
  });

  it('freezes reliability and skills while a case is open', async () => {
    const skillId = await createSkill('Competência protegida');
    const { submissionId } = await runTaskToSubmission({ skillId });

    await db.asUser(
      world.auditorA.id,
      `select * from public.open_non_decision($1, 'contradictory_evidence',
         'Registos do sensor não coincidem com a fotografia submetida.', $2, null, $3,
         'Nova leitura do sensor.')`,
      [world.orgA, world.workerA.id, submissionId],
    );

    const [before] = await db.sql<{ score: string }>(
      `select coalesce(max(score)::text, 'none') as score from public.reliability_scores
       where organisation_id = $1 and user_id = $2`,
      [world.orgA, world.workerA.id],
    );

    // An approval while protected must not move anything.
    await db.asUser(world.managerA.id, `select * from public.review_submission($1, 'approve', 'Aprovado apesar do caso.')`, [
      submissionId,
    ]);

    const [after] = await db.sql<{ score: string }>(
      `select coalesce(max(score)::text, 'none') as score from public.reliability_scores
       where organisation_id = $1 and user_id = $2`,
      [world.orgA, world.workerA.id],
    );
    expect(after!.score).toBe(before!.score);

    const skills = await db.sql(
      `select status from public.professional_skills where user_id = $1 and skill_id = $2`,
      [world.workerA.id, skillId],
    );
    expect(skills).toHaveLength(0); // no skill state was written
  });

  it('tells the affected person exactly why the case is open', async () => {
    const [ndCase] = await db.asUser<{ id: string; explanation: string }>(
      world.auditorA.id,
      `select id, explanation from public.open_non_decision($1, 'conflict_of_interest',
        'O gestor que validou é familiar direto do profissional.', $2)`,
      [world.orgA, world.workerA.id],
    );
    expect(ndCase!.explanation).toMatch(/familiar/i);

    const notifications = await db.asUser<{ body: string }>(
      world.workerA.id,
      `select body from public.notifications where kind = 'non_decision_opened'`,
    );
    expect(notifications[0]!.body).toMatch(/Nenhuma penalização/i);
  });
});

describe('reliability index', () => {
  it('starts neutral and never punishes absence of data', async () => {
    const [calc] = await db.sql<Record<string, unknown>>(
      `select score, sample_size, is_provisional from app.calculate_reliability($1, $2)`,
      [world.orgA, world.workerA.id],
    );
    expect(Number(calc!.score)).toBe(0.5);
    expect(calc!.sample_size).toBe(0);
    expect(calc!.is_provisional).toBe(true);
  });

  it('always exposes its factors, weights and observations', async () => {
    const { submissionId } = await runTaskToSubmission();
    await db.asUser(world.managerA.id, `select * from public.review_submission($1, 'approve', 'Bom trabalho.', 5)`, [
      submissionId,
    ]);

    const [score] = await db.sql<Record<string, unknown>>(
      `select score, factors, weights, sample_size from public.reliability_scores
       where organisation_id = $1 and user_id = $2`,
      [world.orgA, world.workerA.id],
    );
    const factors = score!.factors as Record<string, unknown>;
    expect(factors).toHaveProperty('quality');
    expect(factors).toHaveProperty('punctuality');
    expect(factors).toHaveProperty('observations');
    expect(score!.weights).toHaveProperty('quality');

    // The event log explains the change.
    const [event] = await db.sql<Record<string, unknown>>(
      `select previous_score, new_score, difference, calculation_breakdown, rule_version
       from public.reliability_events where user_id = $1 order by created_at desc limit 1`,
      [world.workerA.id],
    );
    expect(event!.rule_version).toBe('reliability-v1');
    expect(event!.calculation_breakdown).toHaveProperty('formula');
  });

  it('rewards good work and reflects rejections', async () => {
    for (let i = 0; i < 4; i += 1) {
      const { submissionId } = await runTaskToSubmission({ title: `Boa tarefa ${i}` });
      await db.asUser(world.managerA.id, `select * from public.review_submission($1, 'approve', 'Excelente execução.', 5)`, [
        submissionId,
      ]);
    }
    const [good] = await db.sql<{ score: string }>(
      `select score from public.reliability_scores where user_id = $1`,
      [world.workerA.id],
    );
    expect(Number(good!.score)).toBeGreaterThan(0.7);

    // A correction request lowers procedure compliance.
    const { submissionId } = await runTaskToSubmission({ title: 'Tarefa com correção' });
    await db.asUser(
      world.managerA.id,
      `select * from public.review_submission($1, 'request_correction', 'Falta o registo fotográfico final.', 2)`,
      [submissionId],
    );
    await db.sql(`select app.recalculate_reliability($1, $2, 'teste', null)`, [world.orgA, world.workerA.id]);

    const [after] = await db.sql<{ score: string }>(
      `select score from public.reliability_scores where user_id = $1`,
      [world.workerA.id],
    );
    expect(Number(after!.score)).toBeLessThan(Number(good!.score));
  });

  it('cannot be written directly by a client', async () => {
    await expect(
      db.asUser(
        world.workerA.id,
        `insert into public.reliability_scores (organisation_id, user_id, score) values ($1, $2, 1.0)`,
        [world.orgA, world.workerA.id],
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      db.asUser(world.managerA.id, `update public.reliability_scores set score = 1.0`),
    ).rejects.toThrow(/permission denied/i);
  });

  it('honours organisation-specific weights', async () => {
    // Make punctuality everything, quality nothing.
    await db.asUser(
      world.ownerA.id,
      `update public.organisation_settings set reliability_weights = jsonb_build_object(
         'quality', 0.0, 'completion_consistency', 0.0, 'punctuality', 1.0,
         'evidence_integrity', 0.0, 'procedure_compliance', 0.0, 'long_term_consistency', 0.0)
       where organisation_id = $1`,
      [world.orgA],
    );
    const { submissionId } = await runTaskToSubmission({ onTime: false });
    await db.asUser(world.managerA.id, `select * from public.review_submission($1, 'approve', 'Entregue com atraso.', 5)`, [
      submissionId,
    ]);

    const [score] = await db.sql<{ score: string; factors: Record<string, unknown> }>(
      `select score, factors from public.reliability_scores where user_id = $1`,
      [world.workerA.id],
    );
    // Late delivery with punctuality at 100% weight -> score collapses.
    expect(Number(score!.score)).toBeLessThan(0.2);
  });
});

describe('tier engine', () => {
  it('explains every decision: rule version, factors used and not used', async () => {
    const [history] = await db.asUser<Record<string, unknown>>(
      world.managerA.id,
      `select * from public.run_tier_review($1, $2, 'Revisão inicial')`,
      [world.orgA, world.workerA.id],
    );

    expect(history!.rule_version_label).toBe('v1.0.0');
    expect(history!.movement).toBe('initial');
    const factors = history!.factors_considered as Record<string, unknown>;
    expect(factors).toHaveProperty('reliability');
    expect(factors).toHaveProperty('formula');
    const notConsidered = history!.factors_not_considered as string[];
    expect(notConsidered.join(' ')).toMatch(/idade|género/i);
    expect(history!.reason).toBeTruthy();
  });

  it('never places a newcomer in the recovery tier for lack of data', async () => {
    // Tier F is a recovery protocol. An empty history is not poor performance,
    // so a brand-new professional must enter at E (Integration and Development).
    const [calc] = await db.sql<{ tier: string; sublevel: string }>(
      `select tier::text, sublevel::text from app.calculate_tier($1, $2)`,
      [world.orgA, world.workerA.id],
    );
    expect(calc!.tier).toBe('E');

    const [history] = await db.asUser<{ new_tier: string }>(
      world.managerA.id,
      `select new_tier from public.run_tier_review($1, $2, 'Primeira avaliação')`,
      [world.orgA, world.workerA.id],
    );
    expect(history!.new_tier).toBe('E');
  });

  it('does not promote on the strength of a single task', async () => {
    const { submissionId } = await runTaskToSubmission();
    await db.asUser(world.managerA.id, `select * from public.review_submission($1, 'approve', 'Muito bom.', 5)`, [
      submissionId,
    ]);
    const [history] = await db.asUser<{ new_tier: string; confidence: string }>(
      world.managerA.id,
      `select new_tier, confidence from public.run_tier_review($1, $2)`,
      [world.orgA, world.workerA.id],
    );
    // One approved task cannot reach the top tiers.
    expect(['E', 'F', 'D']).toContain(history!.new_tier);
    expect(['insufficient_evidence', 'low_confidence']).toContain(history!.confidence);
  });

  it('blocks a reduction while a dispute is unresolved', async () => {
    // Build a history so the person sits above the bottom tier.
    const skills: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      skills.push(await createSkill(`Competência ${i}`));
    }
    for (let i = 0; i < 6; i += 1) {
      const { submissionId } = await runTaskToSubmission({ title: `Tarefa ${i}`, skillId: skills[i] });
      await db.asUser(world.managerA.id, `select * from public.review_submission($1, 'approve', 'Execução correta.', 5)`, [
        submissionId,
      ]);
    }
    await db.asUser(world.managerA.id, `select * from public.run_tier_review($1, $2)`, [world.orgA, world.workerA.id]);
    const [before] = await db.sql<{ tier: string }>(`select tier from public.tier_scores where user_id = $1`, [
      world.workerA.id,
    ]);

    // Open a dispute, then damage the record.
    const { taskId: disputedTaskId } = await runTaskToSubmission({ title: 'Tarefa disputada' });
    await db.asUser(
      world.workerA.id,
      `select * from public.open_dispute($1, 'Discordo da avaliação',
        'A avaliação não considerou as condições reais do equipamento nesse turno.',
        'Reavaliação da tarefa', null, null, $2)`,
      [world.orgA, disputedTaskId],
    );
    await db.sql(`update public.professional_skills set status = 'expired' where user_id = $1`, [world.workerA.id]);

    const [history] = await db.asUser<{ movement: string; new_tier: string; reason: string }>(
      world.managerA.id,
      `select movement, new_tier, reason from public.run_tier_review($1, $2)`,
      [world.orgA, world.workerA.id],
    );

    expect(history!.movement).toBe('blocked');
    expect(history!.new_tier).toBe(before!.tier);
    expect(history!.reason).toMatch(/disputa/i);
  });

  it('blocks a reduction that rests only on missing data', async () => {
    await db.asUser(world.managerA.id, `select * from public.run_tier_review($1, $2)`, [world.orgA, world.workerA.id]);
    await db.sql(
      `update public.tier_scores set tier = 'B', sublevel = 'B' where organisation_id = $1 and user_id = $2`,
      [world.orgA, world.workerA.id],
    );

    const [history] = await db.asUser<{ movement: string; new_tier: string; reason: string }>(
      world.managerA.id,
      `select movement, new_tier, reason from public.run_tier_review($1, $2)`,
      [world.orgA, world.workerA.id],
    );
    expect(history!.movement).toBe('blocked');
    expect(history!.new_tier).toBe('B');
    expect(history!.reason).toMatch(/insuficiente|provisório/i);
  });

  it('never deletes history and keeps the rule version of each decision', async () => {
    await db.asUser(world.managerA.id, `select * from public.run_tier_review($1, $2)`, [world.orgA, world.workerA.id]);
    await db.asUser(world.managerA.id, `select * from public.run_tier_review($1, $2)`, [world.orgA, world.workerA.id]);

    const history = await db.sql(`select rule_version_label from public.tier_history where user_id = $1`, [
      world.workerA.id,
    ]);
    expect(history.length).toBeGreaterThanOrEqual(2);
    expect(history.every((h) => h.rule_version_label === 'v1.0.0')).toBe(true);

    await expect(db.sql(`delete from public.tier_history where user_id = $1`, [world.workerA.id])).rejects.toThrow(
      /append-only/i,
    );
    await expect(db.sql(`update public.tier_history set new_tier = 'A'`)).rejects.toThrow(/append-only/i);
  });

  it('requires a written reason for a manual override, and audits it', async () => {
    await expect(
      db.asUser(world.ownerA.id, `select * from public.override_tier($1, $2, 'A', 'A', 'porque sim')`, [
        world.orgA,
        world.workerA.id,
      ]),
    ).rejects.toThrow(/pelo menos 20 caracteres/i);

    // A manager cannot override at all.
    await expect(
      db.asUser(
        world.managerA.id,
        `select * from public.override_tier($1, $2, 'A', 'A',
          'Reconhecimento de certificação externa validada pela direção técnica.')`,
        [world.orgA, world.workerA.id],
      ),
    ).rejects.toThrow(/proprietário/i);

    const [history] = await db.asUser<{ is_manual_override: boolean; id: string }>(
      world.ownerA.id,
      `select id, is_manual_override from public.override_tier($1, $2, 'B', 'B+',
        'Reconhecimento de certificação externa validada pela direção técnica.')`,
      [world.orgA, world.workerA.id],
    );
    expect(history!.is_manual_override).toBe(true);

    const audit = await db.sql(
      `select reason from public.audit_logs where action = 'tier.manual_override' and entity_id = $1`,
      [history!.id],
    );
    expect(audit).toHaveLength(1);
  });

  it('cannot be written directly by a client', async () => {
    await expect(
      db.asUser(world.workerA.id, `update public.tier_scores set tier = 'A' where user_id = $1`, [world.workerA.id]),
    ).rejects.toThrow(/permission denied/i);
  });
});

describe('workflow 6 - appeal', () => {
  it('assigns an independent auditor and forbids the original reviewer from closing it', async () => {
    const { submissionId } = await runTaskToSubmission();
    const [validation] = await db.asUser<{ id: string }>(
      world.managerA.id,
      `select id from public.review_submission($1, 'request_correction', 'Evidência insuficiente para aprovar.', 2)`,
      [submissionId],
    );

    const [dispute] = await db.asUser<{ id: string; assigned_reviewer_id: string; respondent_id: string }>(
      world.workerA.id,
      `select id, assigned_reviewer_id, respondent_id from public.open_dispute($1, 'Contesto a correção pedida',
        'A fotografia submetida mostra claramente o equipamento em conformidade com o procedimento.',
        'Aprovação da submissão original', $2)`,
      [world.orgA, validation!.id],
    );

    expect(dispute!.assigned_reviewer_id).toBe(world.auditorA.id);
    expect(dispute!.respondent_id).toBe(world.managerA.id);

    // The manager whose decision is contested cannot close it.
    await expect(
      db.asUser(
        world.managerA.id,
        `select * from public.resolve_dispute($1, 'rejected', 'Mantenho a decisão',
          'A minha avaliação original estava correta e bem fundamentada.')`,
        [dispute!.id],
      ),
    ).rejects.toThrow(/não pode encerrar o recurso/i);

    // Neither can the claimant.
    await expect(
      db.asUser(
        world.workerA.id,
        `select * from public.resolve_dispute($1, 'upheld', 'Tenho razão',
          'Considero que a minha submissão estava completa e conforme.')`,
        [dispute!.id],
      ),
    ).rejects.toThrow(/próprio recurso/i);
  });

  it('reverses the decision and recalculates when the appeal succeeds', async () => {
    const { submissionId } = await runTaskToSubmission();
    const [validation] = await db.asUser<{ id: string }>(
      world.managerA.id,
      `select id from public.review_submission($1, 'request_correction', 'Considero a evidência insuficiente.', 2)`,
      [submissionId],
    );
    const [dispute] = await db.asUser<{ id: string }>(
      world.workerA.id,
      `select id from public.open_dispute($1, 'Contesto',
        'A evidência submetida cumpre integralmente os requisitos definidos na tarefa.',
        'Reavaliação', $2)`,
      [world.orgA, validation!.id],
    );

    const [resolution] = await db.asUser<Record<string, unknown>>(
      world.auditorA.id,
      `select * from public.resolve_dispute($1, 'upheld', 'Submissão aceite',
        'A fotografia cumpre o requisito definido. A decisão original é revertida.',
        'Fotografia com data e hora coincidentes com o turno')`,
      [dispute!.id],
    );
    expect(resolution!.outcome).toBe('upheld');
    expect(resolution!.original_decision).toBe('request_correction');
    expect(resolution!.reliability_recalculated).toBe(true);

    const [reversed] = await db.sql<{ reversed_at: string; state: string }>(
      `select reversed_at, state from public.validations where id = $1`,
      [validation!.id],
    );
    expect(reversed!.reversed_at).toBeTruthy();
    expect(reversed!.state).toBe('reversed');

    const [d] = await db.sql<{ status: string }>(`select status from public.disputes where id = $1`, [dispute!.id]);
    expect(d!.status).toBe('resolved');
  });

  it('restores the previous Tier when a Tier decision is overturned', async () => {
    await db.asUser(world.managerA.id, `select * from public.run_tier_review($1, $2)`, [world.orgA, world.workerA.id]);
    const [override] = await db.asUser<{ id: string }>(
      world.ownerA.id,
      `select id from public.override_tier($1, $2, 'F', 'F-',
        'Despromoção na sequência de incidente reportado internamente.')`,
      [world.orgA, world.workerA.id],
    );

    const [dispute] = await db.asUser<{ id: string }>(
      world.workerA.id,
      `select id from public.open_dispute($1, 'Contesto a descida de Tier',
        'A descida foi aplicada sem que me fosse dada oportunidade de apresentar a minha versão.',
        'Reposição do Tier anterior', null, $2)`,
      [world.orgA, override!.id],
    );

    await db.asUser(
      world.auditorA.id,
      `select * from public.resolve_dispute($1, 'upheld', 'Tier reposto',
        'O incidente não foi comprovado por evidência independente. A descida é revertida.')`,
      [dispute!.id],
    );

    const [score] = await db.sql<{ tier: string }>(`select tier from public.tier_scores where user_id = $1`, [
      world.workerA.id,
    ]);
    expect(score!.tier).toBe('E'); // the value before the override

    const reversal = await db.sql(
      `select movement from public.tier_history where user_id = $1 and movement = 'reversal'`,
      [world.workerA.id],
    );
    expect(reversal).toHaveLength(1);
  });

  it('replaces a reviewer who declares a conflict of interest', async () => {
    const secondAuditor = await createUser(db, 'auditor.a2@example.test', 'Auditor A2');
    await db.sql(
      `insert into public.organisation_memberships (organisation_id, user_id, role, status, joined_at)
       values ($1, $2, 'auditor', 'active', now())`,
      [world.orgA, secondAuditor.id],
    );

    const { taskId } = await runTaskToSubmission({ title: 'Tarefa contestada' });
    const [dispute] = await db.asUser<{ id: string }>(
      world.workerA.id,
      `select id from public.open_dispute($1, 'Contesto a avaliação',
        'Considero que a avaliação não teve em conta o contexto operacional do turno da noite.',
        'Reavaliação independente', null, null, $2)`,
      [world.orgA, taskId],
    );

    await db.asUser(world.auditorA.id, `select public.declare_dispute_conflict($1, 'Trabalhei diretamente no caso.')`, [
      dispute!.id,
    ]);

    const [updated] = await db.sql<{ assigned_reviewer_id: string }>(
      `select assigned_reviewer_id from public.disputes where id = $1`,
      [dispute!.id],
    );
    expect(updated!.assigned_reviewer_id).toBe(secondAuditor.id);

    // The conflicted auditor may no longer resolve it.
    await expect(
      db.asUser(
        world.auditorA.id,
        `select * from public.resolve_dispute($1, 'rejected', 'Mantido',
          'Analisei o caso e considero a decisão original adequada ao contexto.')`,
        [dispute!.id],
      ),
    ).rejects.toThrow(/conflito de interesses/i);
  });

  it('opens a Non-Decision when no independent auditor exists', async () => {
    // Org B has no auditor at all.
    const [taskB] = await db.asUser<{ id: string }>(
      world.ownerB.id,
      `insert into public.tasks (organisation_id, title, status, created_by)
       values ($1, 'Tarefa da organizacao B', 'draft', $2) returning id`,
      [world.orgB, world.ownerB.id],
    );
    const [dispute] = await db.asUser<{ id: string; assigned_reviewer_id: string | null }>(
      world.workerB.id,
      `select id, assigned_reviewer_id from public.open_dispute($1, 'Contesto a decisão',
        'Não concordo com a forma como a minha entrega foi avaliada pela chefia direta.',
        'Revisão independente', null, null, $2)`,
      [world.orgB, taskB!.id],
    );
    expect(dispute!.assigned_reviewer_id).toBeNull();

    const cases = await db.sql(`select reason from public.non_decision_cases where organisation_id = $1`, [world.orgB]);
    expect(cases[0]!.reason).toBe('reviewer_unavailable');
  });

  it('keeps every message as part of the record', async () => {
    const { taskId } = await runTaskToSubmission({ title: 'Tarefa em disputa' });
    const [dispute] = await db.asUser<{ id: string }>(
      world.workerA.id,
      `select id from public.open_dispute($1, 'Contesto',
        'A avaliação não considerou a informação que enviei por escrito ao gestor no início do turno.',
        'Reavaliação', null, null, $2)`,
      [world.orgA, taskId],
    );
    await db.asUser(world.workerA.id, `select * from public.add_dispute_message($1, 'Junto o email enviado.')`, [
      dispute!.id,
    ]);
    await expect(db.sql(`update public.dispute_messages set body = 'alterado'`)).rejects.toThrow(/append-only/i);
    await expect(db.sql(`delete from public.dispute_messages`)).rejects.toThrow(/append-only/i);
  });

  it('hides internal reviewer notes from the claimant', async () => {
    const { taskId } = await runTaskToSubmission({ title: 'Tarefa com nota interna' });
    const [dispute] = await db.asUser<{ id: string }>(
      world.workerA.id,
      `select id from public.open_dispute($1, 'Contesto',
        'Solicito a revisão independente da decisão tomada sobre a minha submissão de ontem.',
        'Reavaliação', null, null, $2)`,
      [world.orgA, taskId],
    );
    await db.asUser(
      world.auditorA.id,
      `select * from public.add_dispute_message($1, 'Nota interna: verificar registo do sensor.', true)`,
      [dispute!.id],
    );

    const asClaimant = await db.asUser(
      world.workerA.id,
      `select id from public.dispute_messages where dispute_id = $1`,
      [dispute!.id],
    );
    expect(asClaimant).toHaveLength(0);

    const asAuditor = await db.asUser(
      world.auditorA.id,
      `select id from public.dispute_messages where dispute_id = $1`,
      [dispute!.id],
    );
    expect(asAuditor).toHaveLength(1);
  });
});

describe('workflow 2 - skill validation', () => {
  it('moves a skill to validated and records the explanation', async () => {
    const skillId = await createSkill('Operar empilhador retrátil', 1);
    const { submissionId } = await runTaskToSubmission({ skillId });

    await db.asUser(
      world.managerA.id,
      `select * from public.review_submission($1, 'approve', 'Manobra executada em segurança.', 5)`,
      [submissionId],
    );

    const [skill] = await db.sql<Record<string, unknown>>(
      `select status, validated_count, is_self_declared from public.professional_skills
       where user_id = $1 and skill_id = $2`,
      [world.workerA.id, skillId],
    );
    expect(skill!.status).toBe('validated');
    expect(skill!.validated_count).toBe(1);
    expect(skill!.is_self_declared).toBe(false);

    const [history] = await db.sql<{ reason: string; new_status: string }>(
      `select reason, new_status from public.skill_history where user_id = $1 and skill_id = $2`,
      [world.workerA.id, skillId],
    );
    expect(history!.new_status).toBe('validated');
    expect(history!.reason).toMatch(/confiança/i);
  });

  it('needs several validations when the skill demands them', async () => {
    const skillId = await createSkill('Manutenção industrial completa', 3);

    for (let i = 0; i < 2; i += 1) {
      const { submissionId } = await runTaskToSubmission({ title: `Manutenção ${i}`, skillId });
      await db.asUser(world.managerA.id, `select * from public.review_submission($1, 'approve', 'Execução correta.', 4)`, [
        submissionId,
      ]);
    }
    const [partial] = await db.sql<{ status: string }>(
      `select status from public.professional_skills where user_id = $1 and skill_id = $2`,
      [world.workerA.id, skillId],
    );
    expect(partial!.status).toBe('demonstrated');

    const { submissionId } = await runTaskToSubmission({ title: 'Manutenção final', skillId });
    await db.asUser(world.managerA.id, `select * from public.review_submission($1, 'approve', 'Terceira validação.', 4)`, [
      submissionId,
    ]);
    const [full] = await db.sql<{ status: string }>(
      `select status from public.professional_skills where user_id = $1 and skill_id = $2`,
      [world.workerA.id, skillId],
    );
    expect(full!.status).toBe('validated');
  });

  it('marks a self-declared skill as unvalidated', async () => {
    const skillId = await createSkill('Competência autodeclarada');
    await db.asUser(world.workerA.id, `select * from public.declare_skill($1, $2, 'Tenho experiência anterior')`, [
      world.orgA,
      skillId,
    ]);
    const [skill] = await db.sql<Record<string, unknown>>(
      `select status, is_self_declared, confidence from public.professional_skills
       where user_id = $1 and skill_id = $2`,
      [world.workerA.id, skillId],
    );
    expect(skill!.is_self_declared).toBe(true);
    expect(skill!.status).toBe('in_development');
    expect(skill!.confidence).toBe('insufficient_evidence');
  });

  it('expiry is a state change, never a penalty', async () => {
    const skillId = await createSkill('Certificação com validade');
    await db.sql(`update public.skills set validity_months = 12 where id = $1`, [skillId]);
    const { submissionId } = await runTaskToSubmission({ skillId });
    await db.asUser(world.managerA.id, `select * from public.review_submission($1, 'approve', 'Certificação obtida.', 5)`, [
      submissionId,
    ]);

    const [before] = await db.sql<{ score: string }>(`select score from public.reliability_scores where user_id = $1`, [
      world.workerA.id,
    ]);

    await db.sql(`update public.professional_skills set expires_at = now() - interval '1 day' where skill_id = $1`, [
      skillId,
    ]);
    const [expired] = await db.sql<{ n: number }>(`select app.expire_due_skills() as n`);
    expect(expired!.n).toBe(1);

    const [skill] = await db.sql<{ status: string }>(
      `select status from public.professional_skills where skill_id = $1`,
      [skillId],
    );
    expect(skill!.status).toBe('expired');

    const [after] = await db.sql<{ score: string }>(`select score from public.reliability_scores where user_id = $1`, [
      world.workerA.id,
    ]);
    expect(after!.score).toBe(before!.score); // no reliability penalty
  });
});
