/**
 * SQL bundle entry point.
 *
 * `generated.ts` is produced by `npm run sql:bundle` from the files in
 * `supabase/migrations` and `supabase/local`, so the browser demo database and
 * the test database are always built from the same SQL that Supabase runs.
 */
export { MIGRATIONS, LOCAL_ONLY_SQL, SEED_SQL, type SqlFile } from './generated.js';
