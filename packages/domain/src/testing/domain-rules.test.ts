/**
 * Guards against drift between the shared TypeScript rules and the database,
 * and pins the behaviour of the permission model.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TASK_STATUSES, type TaskStatus } from '@manifesto/types';
import { canTransition, TASK_TRANSITIONS } from '../task-lifecycle.js';
import { can, permissionsForRoles, SEPARATION_OF_DUTIES, visibleNavigation } from '../permissions.js';
import { explainWeightedScore, isAtLeastConfidence } from '../scales.js';
import { reliabilityWeightsSchema, reviewSubmissionSchema, taskSchema, tierOverrideSchema } from '../schemas.js';
import { AppError, toAppError } from '../errors.js';
import { createTestDatabase, type TestDatabase } from './test-database.js';

describe('task lifecycle parity with the database', () => {
  let db: TestDatabase;

  beforeAll(async () => {
    db = await createTestDatabase();
  });

  afterAll(async () => {
    await db?.close();
  });

  it('the TypeScript transition table matches app.task_transition_allowed exactly', async () => {
    const mismatches: string[] = [];

    for (const from of TASK_STATUSES) {
      for (const to of TASK_STATUSES) {
        const [row] = await db.sql<{ allowed: boolean }>(
          `select app.task_transition_allowed($1::app.task_status, $2::app.task_status) as allowed`,
          [from, to],
        );
        const inDatabase = row!.allowed === true;
        const inTypescript = canTransition(from as TaskStatus, to as TaskStatus);
        if (inDatabase !== inTypescript) {
          mismatches.push(`${from} -> ${to}: db=${inDatabase} ts=${inTypescript}`);
        }
      }
    }

    expect(mismatches).toEqual([]);
  });

  it('covers every status in the transition table', () => {
    for (const status of TASK_STATUSES) {
      expect(TASK_TRANSITIONS).toHaveProperty(status);
    }
  });
});

describe('permission model', () => {
  it('gives a professional no management powers', () => {
    const ctx = { roles: ['professional'] as const };
    expect(can(ctx, 'task.submit')).toBe(true);
    expect(can(ctx, 'tier.view_own')).toBe(true);
    expect(can(ctx, 'dispute.open')).toBe(true);

    expect(can(ctx, 'task.assign')).toBe(false);
    expect(can(ctx, 'validation.review')).toBe(false);
    expect(can(ctx, 'tier.manual_override')).toBe(false);
    expect(can(ctx, 'organisation.manage_members')).toBe(false);
    expect(can(ctx, 'audit.view_organisation')).toBe(false);
  });

  it('does not let a manager override a Tier or resolve a dispute', () => {
    const ctx = { roles: ['manager'] as const };
    expect(can(ctx, 'task.assign')).toBe(true);
    expect(can(ctx, 'validation.review')).toBe(true);
    expect(can(ctx, 'tier.run_review')).toBe(true);

    expect(can(ctx, 'tier.manual_override')).toBe(false);
    expect(can(ctx, 'dispute.resolve')).toBe(false);
    expect(can(ctx, 'organisation.manage_roles')).toBe(false);
  });

  it('gives an auditor independent review powers but no task authority', () => {
    const ctx = { roles: ['auditor'] as const };
    expect(can(ctx, 'dispute.resolve')).toBe(true);
    expect(can(ctx, 'validation.resolve_non_decision')).toBe(true);
    expect(can(ctx, 'audit.view_organisation')).toBe(true);

    expect(can(ctx, 'task.assign')).toBe(false);
    expect(can(ctx, 'task.create')).toBe(false);
    expect(can(ctx, 'tier.manual_override')).toBe(false);
  });

  it('gives a mentor advisory access only', () => {
    const ctx = { roles: ['mentor'] as const };
    expect(can(ctx, 'development.view_mentees')).toBe(true);
    expect(can(ctx, 'validation.review')).toBe(false);
    expect(can(ctx, 'task.assign')).toBe(false);
    expect(can(ctx, 'dispute.resolve')).toBe(false);
  });

  it('unions the permissions of multiple roles', () => {
    const perms = permissionsForRoles(['professional', 'auditor']);
    expect(perms.has('task.submit')).toBe(true);
    expect(perms.has('dispute.resolve')).toBe(true);
  });

  it('grants a platform admin everything', () => {
    expect(can({ roles: [], isPlatformAdmin: true }, 'platform.administer')).toBe(true);
    expect(can({ roles: [], isPlatformAdmin: true }, 'tier.manual_override')).toBe(true);
  });

  it('shows each role a navigation set matching its powers', () => {
    const worker = visibleNavigation({ roles: ['professional'] }).map((n) => n.path);
    expect(worker).toContain('/tasks');
    expect(worker).not.toContain('/validations');
    expect(worker).not.toContain('/members');
    expect(worker).not.toContain('/platform');

    const auditor = visibleNavigation({ roles: ['auditor'] }).map((n) => n.path);
    expect(auditor).toContain('/review-queue');
    expect(auditor).toContain('/audit');
  });
});

describe('separation of duties', () => {
  it('stops a reviewer validating their own submission', () => {
    const ctx = { roles: ['manager'] as const, userId: 'user-1' };
    expect(SEPARATION_OF_DUTIES.canReviewSubmission(ctx, 'user-2')).toBe(true);
    expect(SEPARATION_OF_DUTIES.canReviewSubmission(ctx, 'user-1')).toBe(false);
  });

  it('stops the same person performing the second review', () => {
    const ctx = { roles: ['manager'] as const, userId: 'user-1' };
    expect(SEPARATION_OF_DUTIES.canSecondReview(ctx, 'user-1')).toBe(false);
    expect(SEPARATION_OF_DUTIES.canSecondReview(ctx, 'user-2')).toBe(true);
  });

  it('stops the claimant and the respondent closing an appeal', () => {
    const auditor = { roles: ['auditor'] as const, userId: 'auditor-1' };
    const dispute = { claimant_id: 'worker-1', respondent_id: 'manager-1' };

    expect(SEPARATION_OF_DUTIES.canResolveDispute(auditor, dispute)).toBe(true);
    expect(
      SEPARATION_OF_DUTIES.canResolveDispute({ ...auditor, userId: 'worker-1' }, dispute),
    ).toBe(false);
    expect(
      SEPARATION_OF_DUTIES.canResolveDispute({ ...auditor, userId: 'manager-1' }, dispute),
    ).toBe(false);
    expect(
      SEPARATION_OF_DUTIES.canResolveDispute(auditor, { ...dispute, conflictDeclared: true }),
    ).toBe(false);
  });
});

describe('validation schemas', () => {
  it('requires an explanation of at least 10 characters for a decision', () => {
    const base = { submissionId: '11111111-1111-4111-8111-111111111111', decision: 'approve' as const };
    expect(reviewSubmissionSchema.safeParse({ ...base, explanation: 'ok' }).success).toBe(false);
    expect(
      reviewSubmissionSchema.safeParse({ ...base, explanation: 'Trabalho conforme o procedimento.' }).success,
    ).toBe(true);
  });

  it('requires a reason whenever evidence is ignored', () => {
    const result = reviewSubmissionSchema.safeParse({
      submissionId: '11111111-1111-4111-8111-111111111111',
      decision: 'approve',
      explanation: 'Aprovado com base na fotografia.',
      evidenceIgnored: ['22222222-2222-4222-8222-222222222222'],
    });
    expect(result.success).toBe(false);
  });

  it('requires 20+ characters to justify a manual Tier override', () => {
    const base = {
      userId: '11111111-1111-4111-8111-111111111111',
      tier: 'B' as const,
      sublevel: 'B+' as const,
    };
    expect(tierOverrideSchema.safeParse({ ...base, reason: 'porque sim' }).success).toBe(false);
    expect(
      tierOverrideSchema.safeParse({
        ...base,
        reason: 'Reconhecimento de certificação externa validada pela direção técnica.',
      }).success,
    ).toBe(true);
  });

  it('requires reliability weights to sum to exactly 1', () => {
    expect(
      reliabilityWeightsSchema.safeParse({
        quality: 0.3,
        completion_consistency: 0.2,
        punctuality: 0.15,
        evidence_integrity: 0.15,
        procedure_compliance: 0.1,
        long_term_consistency: 0.1,
      }).success,
    ).toBe(true);

    expect(
      reliabilityWeightsSchema.safeParse({
        quality: 0.5,
        completion_consistency: 0.2,
        punctuality: 0.15,
        evidence_integrity: 0.15,
        procedure_compliance: 0.1,
        long_term_consistency: 0.1,
      }).success,
    ).toBe(false);
  });

  it('rejects a task whose deadline precedes its start', () => {
    const result = taskSchema.safeParse({
      title: 'Tarefa inválida',
      startsAt: '2026-03-10T09:00:00.000Z',
      dueAt: '2026-03-01T09:00:00.000Z',
    });
    expect(result.success).toBe(false);
  });

  it('rejects a maximum effort below the estimate', () => {
    const result = taskSchema.safeParse({ title: 'Tarefa', estimatedHours: 10, maxHours: 4 });
    expect(result.success).toBe(false);
  });
});

describe('scales and explainability', () => {
  it('orders confidence levels correctly', () => {
    expect(isAtLeastConfidence('verified', 'medium_confidence')).toBe(true);
    expect(isAtLeastConfidence('low_confidence', 'medium_confidence')).toBe(false);
  });

  it('reproduces the arithmetic behind a weighted score', () => {
    const rows = explainWeightedScore(
      { quality: 0.8, punctuality: 0.5 },
      { quality: 0.6, punctuality: 0.4 },
    );
    expect(rows[0]!.factor).toBe('quality');
    expect(rows[0]!.contribution).toBeCloseTo(0.48, 5);
    expect(rows[1]!.contribution).toBeCloseTo(0.2, 5);
    const total = rows.reduce((sum, r) => sum + r.contribution, 0);
    expect(total).toBeCloseTo(0.68, 5);
  });
});

describe('error mapping', () => {
  it('maps database privilege errors to a forbidden AppError', () => {
    const mapped = toAppError({ code: '42501', message: 'permission denied for table tasks' });
    expect(mapped.code).toBe('forbidden');
  });

  it('preserves the database message for a business rule violation', () => {
    const mapped = toAppError({ code: '23514', message: 'A decisão exige uma explicação' });
    expect(mapped.code).toBe('validation_failed');
    expect(mapped.userMessage).toMatch(/explicação/);
  });

  it('detects loss of connectivity', () => {
    expect(toAppError(new Error('Failed to fetch')).code).toBe('offline');
  });

  it('passes an AppError through unchanged', () => {
    const original = new AppError('conflict', 'Já existe');
    expect(toAppError(original)).toBe(original);
  });
});
