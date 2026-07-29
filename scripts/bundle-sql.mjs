#!/usr/bin/env node
/**
 * Bundles the SQL sources into a TypeScript module so that:
 *   - the browser demo mode (PGlite) can build a real database from the
 *     exact same migrations that are applied to Supabase;
 *   - tests can apply migrations without filesystem access assumptions.
 *
 * Run automatically before dev / build / test. Never edit the generated file.
 */
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDir = join(root, 'supabase', 'migrations');
const localDir = join(root, 'supabase', 'local');
const seedDir = join(root, 'supabase', 'seed');
const outDir = join(root, 'packages', 'domain', 'src', 'sql');
const outFile = join(outDir, 'generated.ts');

const readSqlDir = (dir) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith('.sql'))
        .sort()
        .map((name) => ({ name, sql: readFileSync(join(dir, name), 'utf8') }))
    : [];

const migrations = readSqlDir(migrationsDir);
const localOnly = readSqlDir(localDir);
const seed = readSqlDir(seedDir);

if (migrations.length === 0) {
  console.error('bundle-sql: no migrations found in %s', migrationsDir);
  process.exit(1);
}

const banner = `// ============================================================
// GENERATED FILE - DO NOT EDIT
// Source: supabase/migrations/*.sql, supabase/local/*.sql
// Regenerate with: npm run sql:bundle
// ============================================================

export interface SqlFile {
  readonly name: string;
  readonly sql: string;
}
`;

const serialise = (entries, constName, doc) =>
  `\n/** ${doc} */\nexport const ${constName}: readonly SqlFile[] = [\n` +
  entries.map((e) => `  { name: ${JSON.stringify(e.name)}, sql: ${JSON.stringify(e.sql)} },`).join('\n') +
  `\n];\n`;

mkdirSync(outDir, { recursive: true });
writeFileSync(
  outFile,
  banner +
    serialise(migrations, 'MIGRATIONS', 'Migrations applied to every environment, in order.') +
    serialise(
      localOnly,
      'LOCAL_ONLY_SQL',
      'Local/test shims that emulate Supabase-managed schemas. Never applied to Supabase.',
    ) +
    serialise(seed, 'SEED_SQL', 'Idempotent demo seed (Cliente Zero).'),
  'utf8',
);

const bytes = migrations.reduce((n, m) => n + m.sql.length, 0);
console.log(
  `bundle-sql: ${migrations.length} migrations (${(bytes / 1024).toFixed(1)} kB) + ${localOnly.length} local shim(s) + ${seed.length} seed file(s) -> ${outFile.replace(root + '/', '')}`,
);
