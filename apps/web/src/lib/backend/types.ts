/**
 * Backend contract.
 *
 * Everything the application needs from a server sits behind this interface.
 * Two implementations exist:
 *
 *   - `supabase`: the real deployment (PostgREST + Auth + Storage).
 *   - `demo`:     an in-browser PostgreSQL (PGlite) running the identical
 *                 migrations, so the pilot can be reviewed before a Supabase
 *                 project exists.
 *
 * Both execute the same SQL functions and are subject to the same Row Level
 * Security policies. There is no mock data path: the demo backend is a real
 * database, only hosted in the browser tab.
 */
import type { Profile, SessionContext } from '@manifesto/types';

export interface AuthUser {
  readonly id: string;
  readonly email: string;
}

export interface QueryOptions {
  /** Positional parameters for the SQL statement / RPC arguments. */
  readonly params?: readonly unknown[];
}

export interface Backend {
  readonly kind: 'supabase' | 'demo';

  // --- Authentication ----------------------------------------------------
  getCurrentUser(): Promise<AuthUser | null>;
  signInWithPassword(email: string, password: string): Promise<AuthUser>;
  signUpWithPassword(email: string, password: string, displayName: string): Promise<AuthUser>;
  signInWithMagicLink(email: string): Promise<{ sent: boolean; devLink?: string }>;
  requestPasswordReset(email: string): Promise<void>;
  signOut(): Promise<void>;
  onAuthChange(callback: (user: AuthUser | null) => void): () => void;

  // --- Data --------------------------------------------------------------
  /**
   * Calls a database function (RPC). This is the primary data path: reads go
   * through `app.*` read models and writes go through `public.*` functions
   * that validate, authorise and audit.
   */
  rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T>;

  /** Reads rows from a table or view. RLS decides what comes back. */
  select<T = unknown>(
    table: string,
    query?: {
      columns?: string;
      filters?: Record<string, unknown>;
      order?: { column: string; ascending?: boolean };
      limit?: number;
      offset?: number;
    },
  ): Promise<T[]>;

  insert<T = unknown>(table: string, values: Record<string, unknown>): Promise<T>;
  update<T = unknown>(table: string, id: string, values: Record<string, unknown>): Promise<T>;

  // --- Storage -----------------------------------------------------------
  uploadEvidence(path: string, file: Blob, contentType: string): Promise<{ path: string }>;
  getSignedUrl(path: string, expiresInSeconds?: number): Promise<string>;

  // --- Session -----------------------------------------------------------
  loadSessionContext(): Promise<SessionContext | null>;
  ensureProfile(user: AuthUser): Promise<Profile>;
}

/** Demo-only extras, used by the demo banner and the account switcher. */
export interface DemoBackend extends Backend {
  readonly kind: 'demo';
  listDemoAccounts(): Promise<Array<{ email: string; displayName: string; role: string; description: string }>>;
  readonly ready: Promise<void>;
}
