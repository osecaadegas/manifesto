/**
 * Supabase backend: the real deployment path.
 *
 * Only the anon key is used here. Every privileged operation goes through a
 * SECURITY DEFINER function in the database, so the browser never holds a
 * key capable of bypassing Row Level Security.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Profile, SessionContext } from '@manifesto/types';
import { AppError, toAppError } from '@manifesto/domain';
import type { AuthUser, Backend } from './types';
import { loadSessionContextVia } from './demo-backend';

const EVIDENCE_BUCKET = 'evidence';

export class SupabaseBackend implements Backend {
  readonly kind = 'supabase' as const;
  private client: SupabaseClient;

  constructor(url: string, anonKey: string) {
    this.client = createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    });
  }

  // --- Authentication ----------------------------------------------------

  async getCurrentUser(): Promise<AuthUser | null> {
    const { data, error } = await this.client.auth.getUser();
    if (error || !data.user?.email) return null;
    return { id: data.user.id, email: data.user.email };
  }

  async signInWithPassword(email: string, password: string): Promise<AuthUser> {
    const { data, error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) throw new AppError('unauthenticated', translateAuthError(error.message), { cause: error });
    return { id: data.user.id, email: data.user.email! };
  }

  async signUpWithPassword(email: string, password: string, displayName: string): Promise<AuthUser> {
    const { data, error } = await this.client.auth.signUp({
      email,
      password,
      options: { data: { display_name: displayName } },
    });
    if (error) throw new AppError('validation_failed', translateAuthError(error.message), { cause: error });
    if (!data.user) throw new AppError('server_error', 'Não foi possível criar a conta.');
    return { id: data.user.id, email: data.user.email! };
  }

  async signInWithMagicLink(email: string): Promise<{ sent: boolean }> {
    const { error } = await this.client.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    if (error) throw toAppError(error);
    return { sent: true };
  }

  async requestPasswordReset(email: string): Promise<void> {
    const { error } = await this.client.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/reset`,
    });
    if (error) throw toAppError(error);
  }

  async signOut(): Promise<void> {
    const { error } = await this.client.auth.signOut();
    if (error) throw toAppError(error);
  }

  onAuthChange(callback: (user: AuthUser | null) => void): () => void {
    const { data } = this.client.auth.onAuthStateChange((_event, session) => {
      const user = session?.user;
      callback(user?.email ? { id: user.id, email: user.email } : null);
    });
    return () => data.subscription.unsubscribe();
  }

  // --- Data --------------------------------------------------------------

  async rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    // PostgREST exposes public functions by bare name; `app.` read models are
    // published through wrappers of the same name in the public schema.
    const name = fn.replace(/^(app|public)\./, '');
    const { data, error } = await this.client.rpc(name, args);
    if (error) throw toAppError(error);
    return data as T;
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
    let builder = this.client.from(stripSchema(table)).select(query.columns ?? '*');

    for (const [column, value] of Object.entries(query.filters ?? {})) {
      if (value === null) builder = builder.is(column, null);
      else if (Array.isArray(value)) builder = builder.in(column, value);
      else builder = builder.eq(column, value as never);
    }

    if (query.order) {
      builder = builder.order(query.order.column, { ascending: query.order.ascending !== false });
    }
    if (query.limit) builder = builder.limit(query.limit);
    if (query.offset) {
      builder = builder.range(query.offset, query.offset + (query.limit ?? 25) - 1);
    }

    const { data, error } = await builder;
    if (error) throw toAppError(error);
    return (data ?? []) as T[];
  }

  async insert<T = unknown>(table: string, values: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.client.from(stripSchema(table)).insert(values).select().single();
    if (error) throw toAppError(error);
    return data as T;
  }

  async update<T = unknown>(table: string, id: string, values: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.client
      .from(stripSchema(table))
      .update(values)
      .eq('id', id)
      .select()
      .single();
    if (error) throw toAppError(error);
    return data as T;
  }

  // --- Storage -----------------------------------------------------------

  async uploadEvidence(path: string, file: Blob, contentType: string): Promise<{ path: string }> {
    const { data, error } = await this.client.storage
      .from(EVIDENCE_BUCKET)
      .upload(path, file, { contentType, upsert: false });
    if (error) throw toAppError(error);
    return { path: data.path };
  }

  async getSignedUrl(path: string, expiresInSeconds = 300): Promise<string> {
    const { data, error } = await this.client.storage
      .from(EVIDENCE_BUCKET)
      .createSignedUrl(path, expiresInSeconds);
    if (error) throw toAppError(error);
    return data.signedUrl;
  }

  // --- Session -----------------------------------------------------------

  async ensureProfile(user: AuthUser): Promise<Profile> {
    const rows = await this.select<Profile>('profiles', { filters: { id: user.id } });
    if (rows[0]) return rows[0];
    // The handle_new_user trigger normally creates this row; if replication
    // is momentarily behind, fail loudly rather than inventing a profile.
    throw new AppError('server_error', 'O perfil ainda não está disponível. Tente novamente dentro de instantes.');
  }

  async loadSessionContext(): Promise<SessionContext | null> {
    const user = await this.getCurrentUser();
    if (!user) return null;
    return loadSessionContextVia(this, user);
  }
}

function stripSchema(table: string): string {
  return table.replace(/^public\./, '');
}

function translateAuthError(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'Email ou palavra-passe incorretos.';
  if (/email not confirmed/i.test(message)) return 'Confirme o seu email antes de iniciar sessão.';
  if (/user already registered/i.test(message)) return 'Já existe uma conta com este email.';
  if (/rate limit/i.test(message)) return 'Demasiadas tentativas. Aguarde um momento.';
  return message;
}
