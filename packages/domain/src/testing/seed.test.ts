/**
 * The demo seed must produce a pilot-realistic organisation, and it must do
 * so through the real engines (not by writing scores by hand).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from './test-database.js';

let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase({ seed: true });
});

afterAll(async () => {
  await db?.close();
});

const count = async (table: string, where = 'true'): Promise<number> => {
  const [row] = await db.sql<{ c: number }>(`select count(*)::int c from ${table} where ${where}`);
  return row!.c;
};

describe('demo seed', () => {
  it('creates the demo organisation with the documented team', async () => {
    const [org] = await db.sql<{ name: string; status: string }>(
      `select name, status from public.organisations where slug = 'nortelog-demo'`,
    );
    expect(org!.status).toBe('active');

    const roles = await db.sql<{ role: string; c: number }>(
      `select role::text, count(*)::int c from public.organisation_memberships group by role`,
    );
    const byRole = Object.fromEntries(roles.map((r) => [r.role, r.c]));
    expect(byRole.org_owner).toBe(1);
    expect(byRole.manager).toBe(2);
    expect(byRole.professional).toBe(10);
    expect(byRole.auditor).toBe(2);
    expect(byRole.mentor).toBe(1);
  });

  it('creates the documented structure, skills and tasks', async () => {
    expect(await count('public.departments')).toBe(3);
    expect(await count('public.teams')).toBeGreaterThanOrEqual(4);
    expect(await count('public.skills')).toBeGreaterThanOrEqual(20);
    expect(await count('public.tasks')).toBeGreaterThanOrEqual(25);
  });

  it('includes validated and unvalidated evidence', async () => {
    expect(await count('public.evidence_items', 'is_locked')).toBeGreaterThan(0);
    expect(await count('public.evidence_items', 'not is_locked')).toBeGreaterThan(0);
    expect(await count('public.evidence_versions', 'file_hash is not null')).toBeGreaterThan(0);
  });

  it('produces a spread of tiers rather than a single value', async () => {
    const tiers = await db.sql<{ sublevel: string }>(`select distinct sublevel::text from public.tier_scores`);
    expect(tiers.length).toBeGreaterThanOrEqual(3);
  });

  it('computes reliability through the real engine, with explanations', async () => {
    const scores = await db.sql<{ score: string; factors: Record<string, unknown>; sample_size: number }>(
      `select score, factors, sample_size from public.reliability_scores`,
    );
    expect(scores.length).toBe(10);
    for (const s of scores) {
      expect(Number(s.score)).toBeGreaterThan(0);
      expect(Number(s.score)).toBeLessThanOrEqual(1);
      expect(s.factors).toHaveProperty('quality');
      expect(s.factors).toHaveProperty('observations');
    }
  });

  it('includes one active dispute, one resolved dispute and a Non-Decision case', async () => {
    expect(await count('public.disputes', `status not in ('resolved','withdrawn')`)).toBeGreaterThanOrEqual(1);
    expect(await count('public.disputes', `status = 'resolved'`)).toBe(1);
    expect(await count('public.dispute_resolutions')).toBe(1);
    expect(await count('public.non_decision_cases', `status <> 'closed'`)).toBeGreaterThanOrEqual(1);
  });

  it('includes workload warnings, development plans and notifications', async () => {
    expect(await count('public.workload_alerts')).toBeGreaterThanOrEqual(1);
    expect(await count('public.development_plans')).toBeGreaterThanOrEqual(2);
    expect(await count('public.development_plan_items')).toBeGreaterThanOrEqual(3);
    expect(await count('public.mentor_assignments')).toBeGreaterThanOrEqual(2);
    expect(await count('public.notifications')).toBeGreaterThan(0);
  });

  it('includes pilot and control groups for the validation model', async () => {
    expect(await count('public.pilot_groups', `kind = 'pilot'`)).toBe(1);
    expect(await count('public.pilot_groups', `kind = 'control'`)).toBe(1);
    expect(await count('public.pilot_group_members')).toBe(10);
  });

  it('is idempotent', async () => {
    const before = await count('public.organisations');
    const { SEED_SQL } = await import('../sql/index.js');
    for (const file of SEED_SQL) {
      await db.raw.exec(file.sql);
    }
    expect(await count('public.organisations')).toBe(before);
  });

  it('produces live KPIs from the seeded data', async () => {
    const [org] = await db.sql<{ id: string }>(`select id from public.organisations where slug = 'nortelog-demo'`);
    const [owner] = await db.sql<{ user_id: string }>(
      `select user_id from public.organisation_memberships
       where organisation_id = $1 and role = 'org_owner'`,
      [org!.id],
    );

    const kpis = await db.asUser<{ metric_key: string; metric_value: string }>(
      owner!.user_id,
      `select metric_key, metric_value::text from app.pilot_kpis($1)`,
      [org!.id],
    );
    const byKey = Object.fromEntries(kpis.map((k) => [k.metric_key, Number(k.metric_value)]));

    expect(byKey.task_completion_rate).toBeGreaterThan(0);
    expect(byKey).toHaveProperty('time_to_validate_hours');
    expect(byKey).toHaveProperty('non_decision_cases');
    expect(byKey).toHaveProperty('high_confidence_decision_rate');
  });

  it('renders every role dashboard from real data', async () => {
    const [org] = await db.sql<{ id: string }>(`select id from public.organisations where slug = 'nortelog-demo'`);
    const member = async (role: string): Promise<string> => {
      const [row] = await db.sql<{ user_id: string }>(
        `select user_id from public.organisation_memberships
         where organisation_id = $1 and role = $2::app.membership_role limit 1`,
        [org!.id, role],
      );
      return row!.user_id;
    };

    const professional = await member('professional');
    const [proDash] = await db.asUser<{ d: Record<string, unknown> }>(
      professional,
      `select app.professional_dashboard($1) as d`,
      [org!.id],
    );
    expect(proDash!.d).toHaveProperty('tier');
    expect(proDash!.d).toHaveProperty('workload');
    expect(proDash!.d).toHaveProperty('skills_summary');

    const manager = await member('manager');
    const [mgrDash] = await db.asUser<{ d: Record<string, unknown> }>(
      manager,
      `select app.manager_dashboard($1) as d`,
      [org!.id],
    );
    expect(mgrDash!.d).toHaveProperty('pending_validations');
    expect(mgrDash!.d).toHaveProperty('team_workload');

    const auditor = await member('auditor');
    const [audDash] = await db.asUser<{ d: Record<string, unknown> }>(
      auditor,
      `select app.auditor_dashboard($1) as d`,
      [org!.id],
    );
    expect(audDash!.d).toHaveProperty('non_decision_cases');
    expect(audDash!.d).toHaveProperty('open_appeals');

    const owner = await member('org_owner');
    const [orgDash] = await db.asUser<{ d: Record<string, unknown> }>(
      owner,
      `select app.organisation_dashboard($1) as d`,
      [org!.id],
    );
    expect(orgDash!.d).toHaveProperty('kpis');
    expect(orgDash!.d).toHaveProperty('tier_distribution');

    // A professional must not be able to open the management dashboards.
    await expect(db.asUser(professional, `select app.manager_dashboard($1)`, [org!.id])).rejects.toThrow(
      /Sem acesso/i,
    );
    await expect(db.asUser(professional, `select app.auditor_dashboard($1)`, [org!.id])).rejects.toThrow(
      /Sem acesso/i,
    );
  });

  it('builds a portable profile export that labels provenance', async () => {
    const [org] = await db.sql<{ id: string }>(`select id from public.organisations where slug = 'nortelog-demo'`);
    const [pro] = await db.sql<{ user_id: string }>(
      `select user_id from public.organisation_memberships
       where organisation_id = $1 and role = 'professional' limit 1`,
      [org!.id],
    );

    const [row] = await db.asUser<{ e: Record<string, unknown> }>(
      pro!.user_id,
      `select payload as e from public.request_export($1)`,
      [org!.id],
    );
    const exported = row!.e;
    expect(exported).toHaveProperty('provenance_legend');
    expect(exported).toHaveProperty('skills');
    expect(exported).toHaveProperty('tier_history');

    const skills = exported.skills as { provenance: string }[];
    if (skills.length > 0) {
      expect(
        skills.every((s) =>
          ['self_declared', 'organisation_validated', 'independently_audited', 'disputed', 'expired'].includes(
            s.provenance,
          ),
        ),
      ).toBe(true);
    }
  });
});
