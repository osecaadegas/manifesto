/**
 * Tenant isolation and RBAC tests (Phase 1).
 *
 * These tests are the security contract of the platform: if any of them
 * fail, data can leak between organisations.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from './test-database.js';
import { addMember, buildTwoOrgWorld, createUser, makePlatformAdmin, type TwoOrgWorld } from './fixtures.js';

let db: TestDatabase;
let world: TwoOrgWorld;

beforeAll(async () => {
  db = await createTestDatabase();
  world = await buildTwoOrgWorld(db);
});

afterAll(async () => {
  await db?.close();
});

describe('organisation isolation', () => {
  it('a member sees only their own organisations', async () => {
    const rows = await db.asUser<{ id: string }>(world.workerA.id, `select id from public.organisations`);
    expect(rows.map((r) => r.id)).toEqual([world.orgA]);
  });

  it('an outsider sees no organisation at all', async () => {
    const rows = await db.asUser(world.outsider.id, `select id from public.organisations`);
    expect(rows).toHaveLength(0);
  });

  it('an anonymous caller sees nothing', async () => {
    const orgs = await db.asAnon(`select id from public.organisations`);
    const profiles = await db.asAnon(`select id from public.profiles`);
    expect(orgs).toHaveLength(0);
    expect(profiles).toHaveLength(0);
  });

  it('a member of org B cannot read org A settings even knowing the id', async () => {
    const rows = await db.asUser(
      world.workerB.id,
      `select organisation_id from public.organisation_settings where organisation_id = $1`,
      [world.orgA],
    );
    expect(rows).toHaveLength(0);
  });

  it('a member of org B cannot insert a department into org A', async () => {
    await expect(
      db.asUser(world.ownerB.id, `insert into public.departments (organisation_id, name) values ($1, 'Injected')`, [
        world.orgA,
      ]),
    ).rejects.toThrow();
  });

  it('a member of org B cannot join org A by inserting a membership', async () => {
    await expect(
      db.asUser(
        world.workerB.id,
        `insert into public.organisation_memberships (organisation_id, user_id, role, status)
         values ($1, $2, 'professional', 'active')`,
        [world.orgA, world.workerB.id],
      ),
    ).rejects.toThrow();
  });

  it('profiles are only visible to colleagues', async () => {
    const seenByColleague = await db.asUser(world.managerA.id, `select id from public.profiles where id = $1`, [
      world.workerA.id,
    ]);
    expect(seenByColleague).toHaveLength(1);

    const seenByStranger = await db.asUser(world.workerB.id, `select id from public.profiles where id = $1`, [
      world.workerA.id,
    ]);
    expect(seenByStranger).toHaveLength(0);
  });
});

describe('role based access control', () => {
  it('a professional cannot create a department', async () => {
    await expect(
      db.asUser(world.workerA.id, `insert into public.departments (organisation_id, name) values ($1, 'Ops')`, [
        world.orgA,
      ]),
    ).rejects.toThrow();
  });

  it('a manager can create a department and a team', async () => {
    const dept = await db.asUser<{ id: string }>(
      world.managerA.id,
      `insert into public.departments (organisation_id, name) values ($1, 'Operacoes') returning id`,
      [world.orgA],
    );
    expect(dept).toHaveLength(1);

    const team = await db.asUser<{ id: string }>(
      world.managerA.id,
      `insert into public.teams (organisation_id, department_id, name) values ($1, $2, 'Turno A') returning id`,
      [world.orgA, dept[0]!.id],
    );
    expect(team).toHaveLength(1);
  });

  it('a manager cannot change organisation settings', async () => {
    await expect(
      db.asUser(
        world.managerA.id,
        `update public.organisation_settings set workload_block_hours = 400 where organisation_id = $1`,
        [world.orgA],
      ),
    ).resolves.toHaveLength(0); // RLS makes the row invisible for UPDATE -> no rows affected

    const [row] = await db.sql(
      `select workload_block_hours from public.organisation_settings where organisation_id = $1`,
      [world.orgA],
    );
    expect(Number(row!.workload_block_hours)).toBe(220);
  });

  it('an owner can change organisation settings', async () => {
    await db.asUser(
      world.ownerA.id,
      `update public.organisation_settings set workload_warning_hours = 170 where organisation_id = $1`,
      [world.orgA],
    );
    const [row] = await db.sql(
      `select workload_warning_hours from public.organisation_settings where organisation_id = $1`,
      [world.orgA],
    );
    expect(Number(row!.workload_warning_hours)).toBe(170);
  });

  // Two independent defences protect the privilege columns:
  //   1. no column-level UPDATE grant for `authenticated`;
  //   2. a BEFORE UPDATE trigger that rejects the change.
  // The grant fires first, so a direct statement is denied outright.
  it('a user cannot promote themselves to platform admin', async () => {
    await expect(
      db.asUser(world.workerA.id, `update public.profiles set is_platform_admin = true where id = $1`, [
        world.workerA.id,
      ]),
    ).rejects.toThrow(/permission denied/i);

    const [row] = await db.sql(`select is_platform_admin from public.profiles where id = $1`, [world.workerA.id]);
    expect(row!.is_platform_admin).toBe(false);
  });

  it('the trigger still rejects escalation if the column grant is ever widened', async () => {
    // Second layer: simulates a future migration mistakenly granting UPDATE on
    // every column. The trigger must keep refusing the privilege change.
    await db.sql(`grant update (is_platform_admin) on public.profiles to authenticated`);
    try {
      await expect(
        db.asUser(world.workerA.id, `update public.profiles set is_platform_admin = true where id = $1`, [
          world.workerA.id,
        ]),
      ).rejects.toThrow(/service role/i);
    } finally {
      await db.sql(`revoke update (is_platform_admin) on public.profiles from authenticated`);
    }

    const [row] = await db.sql(`select is_platform_admin from public.profiles where id = $1`, [world.workerA.id]);
    expect(row!.is_platform_admin).toBe(false);
  });

  it('technical_id is immutable', async () => {
    await expect(
      db.asUser(world.workerA.id, `update public.profiles set technical_id = 'MP-HACKED' where id = $1`, [
        world.workerA.id,
      ]),
    ).rejects.toThrow(/permission denied/i);
  });

  it('a platform admin can see every organisation', async () => {
    const admin = await createUser(db, 'platform.admin@example.test', 'Platform Admin');
    await makePlatformAdmin(db, admin.id);
    const rows = await db.asUser(admin.id, `select id from public.organisations`);
    expect(rows.length).toBeGreaterThanOrEqual(2);
  });
});

describe('organisation settings guarantees', () => {
  it('reliability weights must sum to 1', async () => {
    await expect(
      db.sql(
        `update public.organisation_settings
         set reliability_weights = jsonb_build_object(
           'quality', 0.9, 'completion_consistency', 0.9, 'punctuality', 0.1,
           'evidence_integrity', 0.1, 'procedure_compliance', 0.1, 'long_term_consistency', 0.1)
         where organisation_id = $1`,
        [world.orgA],
      ),
    ).rejects.toThrow(/sum to 1/i);
  });

  it('editing weights clears the pilot-default marker', async () => {
    await db.sql(
      `update public.organisation_settings
       set reliability_weights = jsonb_build_object(
         'quality', 0.35, 'completion_consistency', 0.20, 'punctuality', 0.15,
         'evidence_integrity', 0.15, 'procedure_compliance', 0.05, 'long_term_consistency', 0.10)
       where organisation_id = $1`,
      [world.orgB],
    );
    const [row] = await db.sql(
      `select reliability_weights_are_pilot_defaults f from public.organisation_settings where organisation_id = $1`,
      [world.orgB],
    );
    expect(row!.f).toBe(false);
  });

  it('workload thresholds must be ordered', async () => {
    await expect(
      db.sql(
        `update public.organisation_settings set workload_warning_hours = 300 where organisation_id = $1`,
        [world.orgA],
      ),
    ).rejects.toThrow();
  });

  it('every new organisation gets default settings and a pilot subscription', async () => {
    const [settings] = await db.sql(
      `select workload_block_hours from public.organisation_settings where organisation_id = $1`,
      [world.orgB],
    );
    expect(Number(settings!.workload_block_hours)).toBe(220);

    const [sub] = await db.sql(
      `select p.code from public.subscriptions s join public.plans p on p.id = s.plan_id
       where s.organisation_id = $1`,
      [world.orgB],
    );
    expect(sub!.code).toBe('pilot');
  });
});

describe('last owner protection', () => {
  it('the only owner cannot be demoted or removed', async () => {
    const [membership] = await db.sql<Record<string, unknown>>(
      `select id from public.organisation_memberships
       where organisation_id = $1 and role = 'org_owner'`,
      [world.orgB],
    );
    await expect(
      db.sql(`delete from public.organisation_memberships where id = $1`, [membership!.id]),
    ).rejects.toThrow(/at least one active owner/i);
  });

  it('an owner can be removed once a second owner exists', async () => {
    const second = await createUser(db, 'owner.b2@example.test', 'Owner B2');
    await addMember(db, world.orgB, second, 'org_owner');
    const [membership] = await db.sql<Record<string, unknown>>(
      `select id from public.organisation_memberships
       where organisation_id = $1 and role = 'org_owner' and user_id = $2`,
      [world.orgB, world.ownerB.id],
    );
    await expect(
      db.sql(`delete from public.organisation_memberships where id = $1`, [membership!.id]),
    ).resolves.toBeDefined();
  });
});

describe('audit log', () => {
  it('records organisation creation', async () => {
    const rows = await db.sql(
      `select action from public.audit_logs where organisation_id = $1 and action = 'organisation.created'`,
      [world.orgA],
    );
    expect(rows).toHaveLength(1);
  });

  it('cannot be updated or deleted, even by the table owner', async () => {
    await expect(db.sql(`update public.audit_logs set action = 'tampered'`)).rejects.toThrow(/append-only/i);
    await expect(db.sql(`delete from public.audit_logs`)).rejects.toThrow(/append-only/i);
  });

  it('is readable by owners and auditors but not by ordinary professionals', async () => {
    const asOwner = await db.asUser(world.ownerA.id, `select id from public.audit_logs where organisation_id = $1`, [
      world.orgA,
    ]);
    expect(asOwner.length).toBeGreaterThan(0);

    const asAuditor = await db.asUser(world.auditorA.id, `select id from public.audit_logs where organisation_id = $1`, [
      world.orgA,
    ]);
    expect(asAuditor.length).toBeGreaterThan(0);

    const asWorker = await db.asUser(
      world.workerA.id,
      `select id from public.audit_logs where organisation_id = $1 and actor_id <> $2`,
      [world.orgA, world.workerA.id],
    );
    expect(asWorker).toHaveLength(0);
  });
});

describe('invitations', () => {
  it('a manager can invite a professional and the invitee can accept', async () => {
    const [invite] = await db.asUser<{ invitation_id: string; token: string }>(
      world.managerA.id,
      `select * from public.invite_member($1, 'newbie@example.test', 'professional')`,
      [world.orgA],
    );
    expect(invite!.token).toHaveLength(64);

    const newbie = await createUser(db, 'newbie@example.test', 'Newbie');
    const [membership] = await db.asUser<{ role: string }>(
      newbie.id,
      `select role from public.accept_invitation($1)`,
      [invite!.token],
    );
    expect(membership!.role).toBe('professional');
  });

  it('a manager cannot invite an owner or an auditor', async () => {
    await expect(
      db.asUser(world.managerA.id, `select * from public.invite_member($1, 'x@example.test', 'org_owner')`, [
        world.orgA,
      ]),
    ).rejects.toThrow(/only an organisation owner/i);
  });

  it('a token cannot be reused', async () => {
    const [invite] = await db.asUser<{ token: string }>(
      world.ownerA.id,
      `select * from public.invite_member($1, 'once@example.test', 'professional')`,
      [world.orgA],
    );
    const user = await createUser(db, 'once@example.test', 'Once');
    await db.asUser(user.id, `select * from public.accept_invitation($1)`, [invite!.token]);
    await expect(db.asUser(user.id, `select * from public.accept_invitation($1)`, [invite!.token])).rejects.toThrow(
      /already used/i,
    );
  });

  it('an invitation cannot be accepted by a different email address', async () => {
    const [invite] = await db.asUser<{ token: string }>(
      world.ownerA.id,
      `select * from public.invite_member($1, 'intended@example.test', 'professional')`,
      [world.orgA],
    );
    await expect(db.asUser(world.workerB.id, `select * from public.accept_invitation($1)`, [invite!.token])).rejects.toThrow(
      /different email/i,
    );
  });

  it('an expired invitation is refused', async () => {
    const [invite] = await db.asUser<{ invitation_id: string; token: string }>(
      world.ownerA.id,
      `select * from public.invite_member($1, 'late@example.test', 'professional')`,
      [world.orgA],
    );
    await db.sql(`update public.organisation_invitations set expires_at = now() - interval '1 day' where id = $1`, [
      invite!.invitation_id,
    ]);
    const late = await createUser(db, 'late@example.test', 'Late');
    await expect(db.asUser(late.id, `select * from public.accept_invitation($1)`, [invite!.token])).rejects.toThrow(
      /expired/i,
    );
  });

  it('role changes require a written reason and owner rights', async () => {
    const [membership] = await db.sql<Record<string, unknown>>(
      `select id from public.organisation_memberships where organisation_id = $1 and user_id = $2`,
      [world.orgA, world.workerA.id],
    );
    await expect(
      db.asUser(world.managerA.id, `select * from public.change_member_role($1, 'manager', 'promotion')`, [
        membership!.id,
      ]),
    ).rejects.toThrow(/only an organisation owner/i);

    await expect(
      db.asUser(world.ownerA.id, `select * from public.change_member_role($1, 'manager', 'x')`, [membership!.id]),
    ).rejects.toThrow(/written reason/i);
  });
});
