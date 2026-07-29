/**
 * Backend selection.
 *
 * One instance per browser session, chosen from the environment: a real
 * Supabase project when configured, otherwise the in-browser demo database.
 */
import { readConfig, type AppConfig } from '@manifesto/config';
import type { Backend } from './types';
import { PGliteDemoBackend } from './demo-backend';
import { SupabaseBackend } from './supabase-backend';

export const config: AppConfig = readConfig(import.meta.env as Record<string, string>);

let instance: Backend | null = null;

export function getBackend(): Backend {
  if (instance) return instance;

  instance =
    config.mode === 'supabase'
      ? new SupabaseBackend(config.supabaseUrl!, config.supabaseAnonKey!)
      : new PGliteDemoBackend();

  return instance;
}

export function isDemoBackend(backend: Backend): backend is PGliteDemoBackend {
  return backend.kind === 'demo';
}

export type { Backend, AuthUser, DemoBackend } from './types';
