/**
 * Demo backend: a real PostgreSQL running inside the browser (PGlite).
 *
 * It applies the exact migrations and demo seed used by Supabase, so every
 * rule under test - RLS, triggers, the Tier and Reliability engines - behaves
 * identically. Nothing here is mocked; the only difference is where the
 * database lives and that authentication is simulated locally.
 *
 * Data is persisted to IndexedDB, so a reviewer's work survives a reload.
 */
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { IdbFs } from '@electric-sql/pglite';
import type { Profile, SessionContext } from '@manifesto/types';
import { AppError, toAppError } from '@manifesto/domain';
import type { AuthUser, DemoBackend } from './types';

const DEMO_PASSWORD = 'Manifesto2026!';
const SESSION_KEY = 'manifesto.demo.session';
const DB_NAME = 'manifesto-demo';

/** Accounts documented in the README and offered on the sign-in screen. */
const DEMO_ACCOUNTS = [
  {
    email: 'sofia.marinho@nortelog.test',
    displayName: 'Sofia Marinho',
    role: 'org_owner',
    description: 'Proprietária da organização — configuração, membros, regras e analítica do piloto.',
  },
  {
    email: 'rui.alves@nortelog.test',
    displayName: 'Rui Alves',
    role: 'manager',
    description: 'Gestor de armazém — cria tarefas, atribui trabalho e valida evidências.',
  },
  {
    email: 'marta.silva@nortelog.test',
    displayName: 'Marta Silva',
    role: 'manager',
    description: 'Gestora de manutenção — segunda equipa, segunda perspetiva de validação.',
  },
  {
    email: 'ana.ribeiro@nortelog.test',
    displayName: 'Ana Ribeiro',
    role: 'professional',
    description: 'Profissional — tarefas, evidências, competências, Tier e recursos.',
  },
  {
    email: 'bruno.carvalho@nortelog.test',
    displayName: 'Bruno Carvalho',
    role: 'professional',
    description: 'Profissional com aviso de carga de trabalho acima do limite mensal.',
  },
  {
    email: 'paulo.costa@nortelog.test',
    displayName: 'Paulo Costa',
    role: 'auditor',
    description: 'Auditor independente — Não-Decisão, recursos e revisões de alto impacto.',
  },
  {
    email: 'carlos.mendes@nortelog.test',
    displayName: 'Carlos Mendes',
    role: 'mentor',
    description: 'Mentor — planos de desenvolvimento e acompanhamento de mentorandos.',
  },
] as const;

export class PGliteDemoBackend implements DemoBackend {
  readonly kind = 'demo' as const;
  readonly ready: Promise<void>;

  private db!: PGlite;
  private currentUser: AuthUser | null = null;
  private listeners = new Set<(user: AuthUser | null) => void>();

  constructor() {
    this.ready = this.initialise();
  }

  private async initialise(): Promise<void> {
    this.db = await PGlite.create({
      fs: new IdbFs(DB_NAME),
      extensions: { pgcrypto },
      relaxedDurability: true,
    });

    const probe = await this.db.query<{ applied: boolean }>(
      `select exists (
         select 1 from information_schema.tables
         where table_schema = 'public' and table_name = 'organisations'
       ) as applied`,
    );

    if (!probe.rows[0]?.applied) {
      // Loaded on demand: the SQL bundle is ~380 kB and is only needed the
      // first time a demo database is built, never in Supabase mode.
      const { LOCAL_ONLY_SQL, MIGRATIONS, SEED_SQL } = await import('@manifesto/domain/sql');

      for (const file of [...LOCAL_ONLY_SQL, ...MIGRATIONS, ...SEED_SQL]) {
        try {
          await this.db.exec(file.sql);
        } catch (error) {
          // Surface the failing migration rather than starting half-built.
          throw new Error(`Demo database failed on ${file.name}: ${(error as Error).message}`);
        }
      }
    }

    const stored = localStorage.getItem(SESSION_KEY);
    if (stored) {
      const rows = await this.db.query<{ id: string; email: string }>(
        `select id, email from auth.users where id = $1`,
        [stored],
      );
      this.currentUser = rows.rows[0] ?? null;
      if (!this.currentUser) localStorage.removeItem(SESSION_KEY);
    }
  }

  /**
   * Runs a statement inside a transaction as the `authenticated` role with
   * the current user id set, so RLS applies exactly as it does on Supabase.
   */
  private async runAsCurrentUser<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    await this.ready;
    const role = this.currentUser ? 'authenticated' : 'anon';

    await this.db.exec('begin');
    try {
      await this.db.query(`set local role ${role}`);
      await this.db.query(`select set_config('app.user_id', $1, true)`, [this.currentUser?.id ?? '']);
      const result = await this.db.query<T>(sql, params as unknown[]);
      await this.db.exec('commit');
      return result.rows;
    } catch (error) {
      await this.db.exec('rollback').catch(() => undefined);
      throw toAppError(error);
    }
  }

  /** Privileged statement used only by the simulated auth service. */
  private async runPrivileged<T>(sql: string, params: readonly unknown[] = []): Promise<T[]> {
    await this.ready;
    const result = await this.db.query<T>(sql, params as unknown[]);
    return result.rows;
  }

  // --- Authentication ----------------------------------------------------

  async getCurrentUser(): Promise<AuthUser | null> {
    await this.ready;
    return this.currentUser;
  }

  async signInWithPassword(email: string, password: string): Promise<AuthUser> {
    await this.ready;
    if (password !== DEMO_PASSWORD) {
      throw new AppError('unauthenticated', 'Credenciais inválidas. Na demonstração a palavra-passe é Manifesto2026!');
    }
    const rows = await this.runPrivileged<{ id: string; email: string }>(
      `select id, email from auth.users where lower(email) = lower($1)`,
      [email],
    );
    const user = rows[0];
    if (!user) {
      throw new AppError('unauthenticated', 'Não existe nenhuma conta com este email na demonstração.');
    }
    this.setUser(user);
    await this.recordSecurityEvent('sign_in_success', user.id);
    return user;
  }

  async signUpWithPassword(email: string, password: string, displayName: string): Promise<AuthUser> {
    await this.ready;
    if (password.length < 12) {
      throw new AppError('validation_failed', 'A palavra-passe deve ter pelo menos 12 caracteres.');
    }
    const existing = await this.runPrivileged<{ id: string }>(
      `select id from auth.users where lower(email) = lower($1)`,
      [email],
    );
    if (existing.length > 0) {
      throw new AppError('conflict', 'Já existe uma conta com este email.');
    }
    const rows = await this.runPrivileged<{ id: string; email: string }>(
      `insert into auth.users (email, email_confirmed_at, raw_user_meta_data)
       values ($1, now(), jsonb_build_object('display_name', $2::text))
       returning id, email`,
      [email.toLowerCase(), displayName],
    );
    const user = rows[0]!;
    this.setUser(user);
    return user;
  }

  async signInWithMagicLink(email: string): Promise<{ sent: boolean; devLink?: string }> {
    // No mail server in demo mode: state that plainly instead of pretending.
    const rows = await this.runPrivileged<{ id: string }>(
      `select id from auth.users where lower(email) = lower($1)`,
      [email],
    );
    if (rows.length === 0) {
      throw new AppError('not_found', 'Não existe nenhuma conta com este email na demonstração.');
    }
    return { sent: false, devLink: email };
  }

  async requestPasswordReset(_email: string): Promise<void> {
    throw new AppError(
      'validation_failed',
      'A recuperação de palavra-passe requer um servidor de email. Na demonstração use a palavra-passe Manifesto2026!.',
    );
  }

  async signOut(): Promise<void> {
    if (this.currentUser) {
      await this.recordSecurityEvent('session_revoked', this.currentUser.id);
    }
    this.setUser(null);
  }

  onAuthChange(callback: (user: AuthUser | null) => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  private setUser(user: AuthUser | null): void {
    this.currentUser = user;
    if (user) localStorage.setItem(SESSION_KEY, user.id);
    else localStorage.removeItem(SESSION_KEY);
    for (const listener of this.listeners) listener(user);
  }

  private async recordSecurityEvent(kind: string, userId: string): Promise<void> {
    await this.runPrivileged(
      `insert into public.security_events (user_id, kind, severity, description)
       values ($1, $2::app.security_event_kind, 'info', 'Demonstração local')`,
      [userId, kind],
    ).catch(() => undefined);
  }

  // --- Data --------------------------------------------------------------

  async rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const entries = Object.entries(args);
    const placeholders = entries.map((_, i) => `$${i + 1}`).join(', ');
    const values = entries.map(([, v]) => (v === undefined ? null : v));

    // `app.*` read models return a single value; `public.*` writers return rows.
    const isScalarReadModel = fn.startsWith('app.') && fn.endsWith('_dashboard');
    const sql = isScalarReadModel
      ? `select ${fn}(${placeholders}) as result`
      : `select * from ${fn}(${placeholders})`;

    const rows = await this.runAsCurrentUser<Record<string, unknown>>(sql, values);

    if (isScalarReadModel) {
      return (rows[0]?.result ?? null) as T;
    }
    return rows as T;
  }

  async select<T = unknown>(
    table: string,
    query: {
      columns?: string;
      filters?: Record<string, unknown>;
      order?: { column: string; ascending?: boolean };
      limit?: number;
      offset?: number;
    } = {},
  ): Promise<T[]> {
    const params: unknown[] = [];
    const where: string[] = [];

    for (const [column, value] of Object.entries(query.filters ?? {})) {
      if (value === null) {
        where.push(`${column} is null`);
      } else if (Array.isArray(value)) {
        if (value.length === 0) {
          where.push('false');
          continue;
        }
        params.push(value);
        where.push(`${column} = any($${params.length})`);
      } else {
        params.push(value);
        where.push(`${column} = $${params.length}`);
      }
    }

    let sql = `select ${query.columns ?? '*'} from ${table}`;
    if (where.length > 0) sql += ` where ${where.join(' and ')}`;
    if (query.order) {
      sql += ` order by ${query.order.column} ${query.order.ascending === false ? 'desc' : 'asc'}`;
    }
    if (query.limit) sql += ` limit ${Number(query.limit)}`;
    if (query.offset) sql += ` offset ${Number(query.offset)}`;

    return this.runAsCurrentUser<T>(sql, params);
  }

  async insert<T = unknown>(table: string, values: Record<string, unknown>): Promise<T> {
    const entries = Object.entries(values).filter(([, v]) => v !== undefined);
    const columns = entries.map(([k]) => k).join(', ');
    const placeholders = entries.map((_, i) => `$${i + 1}`).join(', ');
    const rows = await this.runAsCurrentUser<T>(
      `insert into ${table} (${columns}) values (${placeholders}) returning *`,
      entries.map(([, v]) => v),
    );
    return rows[0] as T;
  }

  async update<T = unknown>(table: string, id: string, values: Record<string, unknown>): Promise<T> {
    const entries = Object.entries(values).filter(([, v]) => v !== undefined);
    const sets = entries.map(([k], i) => `${k} = $${i + 1}`).join(', ');
    const rows = await this.runAsCurrentUser<T>(
      `update ${table} set ${sets} where id = $${entries.length + 1} returning *`,
      [...entries.map(([, v]) => v), id],
    );
    if (rows.length === 0) {
      throw new AppError('forbidden', 'Não foi possível atualizar este registo (sem permissão ou inexistente).');
    }
    return rows[0] as T;
  }

  // --- Storage -----------------------------------------------------------

  /**
   * Evidence files are held in IndexedDB in demo mode. The database still
   * stores the path and the SHA-256 hash, so the integrity model is real.
   */
  async uploadEvidence(path: string, file: Blob, contentType: string): Promise<{ path: string }> {
    const buffer = await file.arrayBuffer();
    await idbPut(path, new Blob([buffer], { type: contentType }));
    return { path };
  }

  async getSignedUrl(path: string): Promise<string> {
    const blob = await idbGet(path);
    if (!blob) {
      throw new AppError('not_found', 'Ficheiro de evidência não encontrado no armazenamento local.');
    }
    return URL.createObjectURL(blob);
  }

  // --- Session -----------------------------------------------------------

  async ensureProfile(user: AuthUser): Promise<Profile> {
    const rows = await this.runPrivileged<Profile>(`select * from public.profiles where id = $1`, [user.id]);
    if (rows[0]) return rows[0];

    const created = await this.runPrivileged<Profile>(
      `insert into public.profiles (id, technical_id, display_name)
       values ($1, app.generate_technical_id(), $2) returning *`,
      [user.id, user.email.split('@')[0]],
    );
    return created[0]!;
  }

  async loadSessionContext(): Promise<SessionContext | null> {
    const user = await this.getCurrentUser();
    if (!user) return null;
    return loadSessionContextVia(this, user);
  }

  async listDemoAccounts(): Promise<
    Array<{ email: string; displayName: string; role: string; description: string }>
  > {
    return DEMO_ACCOUNTS.map((a) => ({ ...a }));
  }
}

// ---------------------------------------------------------------------------
// Minimal IndexedDB blob store for demo evidence files.
// ---------------------------------------------------------------------------

const BLOB_DB = 'manifesto-demo-files';
const BLOB_STORE = 'files';

function openBlobDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(BLOB_DB, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(BLOB_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function idbPut(key: string, blob: Blob): Promise<void> {
  const db = await openBlobDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(BLOB_STORE, 'readwrite');
    tx.objectStore(BLOB_STORE).put(blob, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function idbGet(key: string): Promise<Blob | null> {
  const db = await openBlobDb();
  const blob = await new Promise<Blob | null>((resolve, reject) => {
    const tx = db.transaction(BLOB_STORE, 'readonly');
    const request = tx.objectStore(BLOB_STORE).get(key);
    request.onsuccess = () => resolve((request.result as Blob) ?? null);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return blob;
}

// ---------------------------------------------------------------------------
// Shared session assembly, used by both backends.
// ---------------------------------------------------------------------------

export async function loadSessionContextVia(backend: {
  select: <T>(table: string, query?: Record<string, unknown>) => Promise<T[]>;
  ensureProfile: (user: AuthUser) => Promise<Profile>;
}, user: AuthUser): Promise<SessionContext> {
  const profile = await backend.ensureProfile(user);

  const memberships = await backend.select<{
    id: string;
    organisation_id: string;
    user_id: string;
    role: SessionContext['memberships'][number]['membership']['role'];
    status: 'invited' | 'active' | 'suspended' | 'left';
    job_title: string | null;
    joined_at: string | null;
    created_at: string;
    invited_email: string | null;
  }>('public.organisation_memberships', { filters: { user_id: user.id, status: 'active' } });

  const organisationIds = [...new Set(memberships.map((m) => m.organisation_id))];
  const organisations =
    organisationIds.length > 0
      ? await backend.select<SessionContext['memberships'][number]['organisation']>('public.organisations', {
          filters: { id: organisationIds },
        })
      : [];

  const active = organisations.map((organisation) => {
    const forOrg = memberships.filter((m) => m.organisation_id === organisation.id);
    return {
      organisation,
      membership: forOrg[0]!,
      roles: forOrg.map((m) => m.role),
    };
  });

  return {
    profile,
    memberships: active,
    activeOrganisationId: active[0]?.organisation.id ?? null,
  };
}
