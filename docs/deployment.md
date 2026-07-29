# Deployment guide

Web on **Vercel**, database and auth on **Supabase**.

## 1. Supabase project

```bash
npm install -g supabase
supabase login
supabase link --project-ref <your-project-ref>
supabase db push                 # applies supabase/migrations in order
```

Verify: Studio → Database → Tables should show 69 tables, and
Authentication → Policies should show RLS enabled on all of them.

### Wire the auth trigger

`0005_tenancy_rpc.sql` creates `on_auth_user_created` on `auth.users`. If your
project restricts triggers on `auth`, apply it once from the SQL editor:

```sql
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
```

### Storage

`0022_storage.sql` creates the private `evidence` bucket and its policies. If
the migration reported insufficient privilege, create the bucket in the
dashboard (private, 50 MB limit) and re-run that file from the SQL editor.

### Demo data (optional)

```bash
psql "$SUPABASE_DB_URL" -f supabase/seed/seed.sql
```

The seed creates identities in `auth.users` without passwords. To sign in as a
demo account, set one from the dashboard or use magic-link sign-in.

## 2. Web application

```bash
vercel link
vercel env add VITE_SUPABASE_URL production
vercel env add VITE_SUPABASE_ANON_KEY production
vercel --prod
```

`vercel.json` already sets the build command, SPA rewrites, immutable asset
caching and security headers (CSP, HSTS, `X-Frame-Options: DENY`,
`Referrer-Policy`, and a `Permissions-Policy` that allows the camera for
evidence capture while denying microphone).

> The CSP includes `'wasm-unsafe-eval'` because PGlite (demo mode) is
> WebAssembly. If you deploy with Supabase configured and want to forbid demo
> mode entirely, remove that token and drop the `@electric-sql/pglite`
> dependency from `apps/web`.

## 3. Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `VITE_SUPABASE_URL` | Vercel | Project URL (public) |
| `VITE_SUPABASE_ANON_KEY` | Vercel | Anon key — safe: RLS bounds it |
| `VITE_FORCE_DEMO` | Vercel | Set `true` to force demo mode |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase secrets only | Bypasses RLS. **Never** in frontend |
| `SUPABASE_DB_URL` | CI / local | Migrations and scheduled jobs |
| `AI_PROVIDER_API_KEY` | Supabase secrets | Optional assistant |
| `AI_PROVIDER` / `AI_PROVIDER_MODEL` | Supabase secrets | `openai` or `anthropic` |
| `EMAIL_PROVIDER_API_KEY` | Supabase secrets | Optional; notifications queue until set |

Leaving the Supabase variables blank is a supported configuration: the app runs
in demo mode. `readConfig()` also treats `.env.example` placeholders as absent.

## 4. Edge functions (optional)

```bash
supabase secrets set AI_PROVIDER_API_KEY=... AI_PROVIDER=openai
supabase functions deploy ai-assistant
```

The application works fully without this. With no key configured the assistant
still answers from the database, deterministically.

## 5. Scheduled job

Run `public.run_daily_maintenance()` once a day (skill expiry, deadline
warnings). With `pg_cron`:

```sql
select cron.schedule('manifesto-daily', '0 6 * * *',
                     $$ select public.run_daily_maintenance() $$);
```

It is granted to `service_role` only.

## 6. Post-deployment checks

- [ ] Sign up, create an organisation, land on the dashboard
- [ ] Create → assign → accept → submit → validate a task
- [ ] Confirm the audit log recorded every step
- [ ] Sign in as a second organisation and confirm zero cross-visibility
- [ ] Upload evidence and open it through a signed URL
- [ ] Trigger a workload block and confirm the override demands justification
- [ ] Install the PWA and confirm the shell loads offline
- [ ] Run `npm run verify` against the deployed migration set

## Rollback

Migrations are additive and ordered. To roll back the web tier, redeploy the
previous Vercel build — schema changes are backwards compatible within a pilot
release. Never hand-edit an applied migration; add a new one.
