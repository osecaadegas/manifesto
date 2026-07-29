/**
 * In-process PostgreSQL for tests (PGlite = real PostgreSQL compiled to WASM).
 *
 * Applies the local auth shim followed by every production migration, so RLS
 * policies, triggers, constraints and functions are exercised exactly as they
 * will be on Supabase.
 */
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { LOCAL_ONLY_SQL, MIGRATIONS, SEED_SQL } from '../sql/index.js';

export interface TestDatabase {
  /** Run SQL as the table owner, bypassing RLS. Use for setup/teardown. */
  readonly sql: (query: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
  /** Run SQL as `authenticated` with the given user id, so RLS applies. */
  readonly asUser: <T = Record<string, unknown>>(
    userId: string | null,
    query: string,
    params?: unknown[],
  ) => Promise<T[]>;
  /** Run SQL as the anonymous (signed-out) role. */
  readonly asAnon: <T = Record<string, unknown>>(query: string, params?: unknown[]) => Promise<T[]>;
  readonly close: () => Promise<void>;
  readonly raw: PGlite;
}

export interface CreateTestDatabaseOptions {
  /** Apply the demo seed after migrations. Default false. */
  readonly seed?: boolean;
}

/** Applies the full schema to a fresh in-memory database. */
export async function createTestDatabase(options: CreateTestDatabaseOptions = {}): Promise<TestDatabase> {
  const db = await PGlite.create({ extensions: { pgcrypto } });

  const files = options.seed ? [...LOCAL_ONLY_SQL, ...MIGRATIONS, ...SEED_SQL] : [...LOCAL_ONLY_SQL, ...MIGRATIONS];
  for (const file of files) {
    try {
      await db.exec(file.sql);
    } catch (error) {
      throw new Error(`Failed applying ${file.name}: ${(error as Error).message}`, { cause: error });
    }
  }

  const sql = async (query: string, params: unknown[] = []) => {
    const result = await db.query(query, params);
    return result.rows as Record<string, unknown>[];
  };

  /**
   * Each call runs in its own transaction with `set local role` so the session
   * always returns to the owner role, even when a statement raises.
   */
  const runAs = async <T>(role: string, userId: string | null, query: string, params: unknown[]): Promise<T[]> => {
    await db.exec('begin');
    try {
      await db.query(`set local role ${role}`);
      await db.query(`select set_config('app.user_id', $1, true)`, [userId ?? '']);
      const result = await db.query(query, params);
      await db.exec('commit');
      return result.rows as T[];
    } catch (error) {
      await db.exec('rollback').catch(() => undefined);
      throw error;
    }
  };

  return {
    sql,
    asUser: (userId, query, params = []) => runAs('authenticated', userId, query, params),
    asAnon: (query, params = []) => runAs('anon', null, query, params),
    close: () => db.close(),
    raw: db,
  };
}
