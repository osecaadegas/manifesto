/**
 * @manifesto/config
 *
 * Runtime configuration, read once and validated.
 *
 * The platform must build and run without secrets: when no Supabase project
 * is configured the application starts in DEMO mode, backed by an in-browser
 * PostgreSQL (PGlite) running the very same migrations. That keeps the pilot
 * installable and reviewable before credentials exist, without ever shipping
 * mock data or fake buttons.
 */

export type BackendMode = 'supabase' | 'demo';

export interface AppConfig {
  readonly mode: BackendMode;
  readonly supabaseUrl: string | null;
  readonly supabaseAnonKey: string | null;
  readonly appName: string;
  readonly defaultLocale: 'pt' | 'en';
  readonly aiProvider: string | null;
  readonly commitSha: string | null;
  readonly isProduction: boolean;
}

interface RawEnv {
  VITE_SUPABASE_URL?: string;
  VITE_SUPABASE_ANON_KEY?: string;
  VITE_APP_NAME?: string;
  VITE_DEFAULT_LOCALE?: string;
  VITE_AI_PROVIDER?: string;
  VITE_COMMIT_SHA?: string;
  VITE_FORCE_DEMO?: string;
  PROD?: boolean;
}

const clean = (value: string | undefined): string | null => {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return null;
  // Placeholder values from .env.example must not be treated as real config.
  if (/^(your|changeme|placeholder|todo|xxx)/i.test(trimmed)) return null;
  return trimmed;
};

export function readConfig(env: RawEnv): AppConfig {
  const supabaseUrl = clean(env.VITE_SUPABASE_URL);
  const supabaseAnonKey = clean(env.VITE_SUPABASE_ANON_KEY);
  const forceDemo = clean(env.VITE_FORCE_DEMO) === 'true';

  const hasSupabase =
    !forceDemo &&
    supabaseUrl !== null &&
    supabaseAnonKey !== null &&
    /^https?:\/\//.test(supabaseUrl);

  const locale = clean(env.VITE_DEFAULT_LOCALE);

  return {
    mode: hasSupabase ? 'supabase' : 'demo',
    supabaseUrl: hasSupabase ? supabaseUrl : null,
    supabaseAnonKey: hasSupabase ? supabaseAnonKey : null,
    appName: clean(env.VITE_APP_NAME) ?? 'Manifesto Platform',
    defaultLocale: locale === 'en' ? 'en' : 'pt',
    aiProvider: clean(env.VITE_AI_PROVIDER),
    commitSha: clean(env.VITE_COMMIT_SHA),
    isProduction: env.PROD === true,
  };
}

/** Feature flags resolved on the client. Server-side flags live in the DB. */
export const CLIENT_FEATURES = {
  /** Billing enforcement stays off for the private pilot. */
  billingEnforcement: false,
  /** The assistant is only offered when a provider is configured. */
  aiAssistant: (config: AppConfig): boolean => config.aiProvider !== null,
  offlineDrafts: true,
  pwaInstallPrompt: true,
} as const;
