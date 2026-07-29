/**
 * Deterministic fixtures for tests.
 *
 * Creates auth identities and organisations through the same RPCs the
 * application uses, so tests exercise production code paths.
 */
import type { TestDatabase } from './test-database.js';

export interface TestUser {
  readonly id: string;
  readonly email: string;
}

export async function createUser(db: TestDatabase, email: string, displayName?: string): Promise<TestUser> {
  const rows = await db.sql(
    `insert into auth.users (email, email_confirmed_at, raw_user_meta_data)
     values ($1, now(), jsonb_build_object('display_name', $2::text))
     returning id`,
    [email, displayName ?? email.split('@')[0]],
  );
  return { id: rows[0]!.id as string, email };
}

export async function makePlatformAdmin(db: TestDatabase, userId: string): Promise<void> {
  await db.sql(`update public.profiles set is_platform_admin = true where id = $1`, [userId]);
}

export async function createOrganisation(db: TestDatabase, owner: TestUser, name: string): Promise<string> {
  const rows = await db.asUser<{ id: string }>(owner.id, `select id from public.create_organisation($1)`, [name]);
  return rows[0]!.id;
}

/** Adds a member directly (bypassing the invitation email round-trip). */
export async function addMember(
  db: TestDatabase,
  organisationId: string,
  user: TestUser,
  role: 'org_owner' | 'manager' | 'professional' | 'auditor' | 'mentor',
): Promise<string> {
  const rows = await db.sql(
    `insert into public.organisation_memberships (organisation_id, user_id, role, status, joined_at)
     values ($1, $2, $3::app.membership_role, 'active', now())
     returning id`,
    [organisationId, user.id, role],
  );
  return rows[0]!.id as string;
}

/** A complete two-organisation world used by isolation tests. */
export interface TwoOrgWorld {
  readonly orgA: string;
  readonly orgB: string;
  readonly ownerA: TestUser;
  readonly managerA: TestUser;
  readonly workerA: TestUser;
  readonly auditorA: TestUser;
  readonly ownerB: TestUser;
  readonly workerB: TestUser;
  readonly outsider: TestUser;
}

export async function buildTwoOrgWorld(db: TestDatabase): Promise<TwoOrgWorld> {
  const ownerA = await createUser(db, 'owner.a@example.test', 'Owner A');
  const managerA = await createUser(db, 'manager.a@example.test', 'Manager A');
  const workerA = await createUser(db, 'worker.a@example.test', 'Worker A');
  const auditorA = await createUser(db, 'auditor.a@example.test', 'Auditor A');
  const ownerB = await createUser(db, 'owner.b@example.test', 'Owner B');
  const workerB = await createUser(db, 'worker.b@example.test', 'Worker B');
  const outsider = await createUser(db, 'outsider@example.test', 'Outsider');

  const orgA = await createOrganisation(db, ownerA, 'Alpha Logistica');
  const orgB = await createOrganisation(db, ownerB, 'Beta Industria');

  await addMember(db, orgA, managerA, 'manager');
  await addMember(db, orgA, workerA, 'professional');
  await addMember(db, orgA, auditorA, 'auditor');
  await addMember(db, orgB, workerB, 'professional');

  return { orgA, orgB, ownerA, managerA, workerA, auditorA, ownerB, workerB, outsider };
}
