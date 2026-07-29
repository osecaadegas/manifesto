# Setup guide

## Requirements

- Node.js 20 or later
- npm 10 or later
- No database required for local development

## Install and run

```bash
git clone <repository-url>
cd manifesto
npm install
npm run dev            # http://localhost:5173
```

`npm install` triggers no build step. `npm run dev` regenerates the SQL bundle
and starts Vite.

With no Supabase credentials the app runs in **demo mode**: a real PostgreSQL
(PGlite/WASM) starts in the browser, applies all 23 migrations plus the demo
seed, and persists to IndexedDB. First load takes a few seconds while the
database is built; subsequent loads are instant.

Sign in with any account from the README (password `Manifesto2026!`), or click
one on the sign-in screen.

### Resetting the demo database

Clear the site's IndexedDB storage (DevTools → Application → Storage) and
reload. The database is rebuilt from the migrations and reseeded.

## Connecting to Supabase

```bash
cp .env.example .env.local
```

Fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, then restart. The app
detects real credentials and switches backend automatically. Placeholder values
are ignored, so a partially filled file will not half-break the app.

## Development commands

| Command | Purpose |
|---|---|
| `npm run dev` | Web app with hot reload |
| `npm run verify` | typecheck + lint + tests — run before committing |
| `npm run test` | Full suite against a real PostgreSQL (PGlite) |
| `npm run test:watch` | Watch mode |
| `npm run build` | Production build |
| `npm run preview` | Serve the production build locally |
| `npm run sql:bundle` | Regenerate the SQL bundle after editing migrations |

## Project layout

```
apps/web/src/
  app/         Shell, routing, session, theme
  screens/     One folder per area; screens call services only
  components/  Domain-aware composites (dialogs, badges, panels)
  services/    The only path to data
  lib/backend/ Supabase and PGlite adapters
  i18n/        pt (default) and en, type-checked
packages/      domain · types · ui · config
supabase/      migrations · seed · functions
```

## Adding a migration

1. Create `supabase/migrations/00NN_description.sql`.
2. Run `npm run sql:bundle`.
3. Run `npm run test` — the suite applies every migration from scratch, so a
   broken migration fails immediately.
4. If you changed a rule mirrored in TypeScript (for example the task
   lifecycle), update `packages/domain` too; the parity test enforces it.

## Troubleshooting

**Demo database fails to start.** Check the console for the failing migration
name — the error is surfaced deliberately rather than swallowed. Clear
IndexedDB and reload.

**`tsc -b` reports stale output.** Run
`find . -name "*.tsbuildinfo" -not -path "*/node_modules/*" -delete`.

**Tests are slow.** Each test file boots its own PostgreSQL. ~80 s for the full
suite is expected. Use `npx vitest run <file>` while iterating.
