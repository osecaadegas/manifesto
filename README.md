# MANIFESTO PLATFORM

**Internal MVP name: Cliente Zero**

An evidence-based professional identity platform. Instead of judging people by
CVs, job titles or opinions, it records what actually happened: tasks assigned,
evidence submitted, skills demonstrated, decisions taken — and *why*.

Every consequential decision in this system is **explainable, evidenced,
auditable, contestable and reversible**. When the evidence does not support a
conclusion, the platform refuses to draw one.

---

## Quick start

```bash
npm install
npm run dev            # http://localhost:5173
```

No credentials required. With no Supabase project configured the application
starts in **demo mode**: a real PostgreSQL database (PGlite, compiled to
WebAssembly) runs *inside the browser tab*, applying the exact same migrations
and seed data used in production. Row Level Security, triggers, the Tier engine
and the Reliability engine all behave identically — only the location of the
database differs.

### Demo accounts

Password for all: `Manifesto2026!`

| Email | Role | What to look at |
|---|---|---|
| `sofia.marinho@nortelog.test` | Organisation owner | Pilot analytics, members, Tier rules, audit log |
| `rui.alves@nortelog.test` | Manager | Create/assign tasks, validate evidence, workload gate |
| `marta.silva@nortelog.test` | Manager | Second reviewer for high-impact decisions |
| `ana.ribeiro@nortelog.test` | Professional | Tasks, evidence, skills, Tier explanation, appeals |
| `bruno.carvalho@nortelog.test` | Professional | Workload warning above the monthly threshold |
| `paulo.costa@nortelog.test` | Auditor | Non-Decision cases, appeals, independent review |
| `carlos.mendes@nortelog.test` | Mentor | Development plans and mentees |

> The demo organisation ("NorteLog Operações") contains 16 people, 25 tasks
> across every status, 22 Skills Atómicas, a realistic Tier spread, an active
> dispute, a resolved dispute and an open Non-Decision case. All of it is
> generated through the real engines — none of it is hardcoded.

---

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` | Start the web app |
| `npm run build` | Production build (type-checked) |
| `npm run test` | Full test suite (145 tests) |
| `npm run typecheck` | TypeScript project references, strict mode |
| `npm run lint` | ESLint |
| `npm run verify` | typecheck + lint + tests — run before every commit |
| `npm run sql:bundle` | Regenerate the SQL bundle from `supabase/migrations` |

---

## What the platform guarantees

These are enforced **in the database**, not in the interface, so they hold even
if a client is compromised or replaced by a future mobile app.

| Guarantee | Where it lives |
|---|---|
| No Tier reduction during an unresolved dispute | `app.calculate_tier` → `blocking_reasons` |
| No Tier reduction from thin data or low confidence | `public.run_tier_review` → `movement = 'blocked'` |
| A newcomer enters at Tier E, never in the F recovery protocol | `app.calculate_tier` entry floor |
| Nobody validates their own submission | `public.review_submission` |
| The author of a contested decision cannot close the appeal | `public.resolve_dispute` |
| High-impact decisions need a second, independent reviewer | `validations.requires_second_reviewer` |
| Reviewers who disagree produce a Non-Decision, not a penalty | `public.second_review` |
| A rejection unsupported by evidence is refused | `public.review_submission` |
| Evidence supporting a decision can never be deleted | `evidence_items.is_locked` + trigger |
| Evidence is versioned, never overwritten | `evidence_versions` (append-only) |
| Audit logs, Tier history and reliability events cannot be edited | `app.forbid_mutation()` triggers |
| A blocked assignment still records the attempt | `public.assign_task` returns a refusal |
| Overrides require a written justification (≥20 chars) | `workload_overrides` CHECK + RPC |
| Missing data never causes a penalty | Neutral 0.5 start; expiry is a state change |
| Tenants are fully isolated | Default-deny RLS on every table |

Each of these has a dedicated test. If one breaks, the suite fails.

---

## Architecture

```
apps/web            React 19 + Vite + Tailwind 4. UI only.
packages/domain     Business rules, permissions, Zod schemas. No React.
packages/types      Shared domain types mirroring the SQL schema.
packages/ui         Accessible component system. No domain knowledge.
packages/config     Environment parsing and feature flags.
supabase/migrations 23 ordered SQL migrations — the source of truth.
supabase/seed       Idempotent demo organisation.
supabase/functions  Edge functions (Mediation Assistant).
docs/               Architecture, engines, RLS, deployment, guides.
```

**The database is the source of truth.** Business rules live in SQL functions
and RLS policies. The TypeScript layer mirrors them so the interface can
anticipate an outcome and explain it — never to replace the server-side check.
A test asserts that the task lifecycle in TypeScript matches
`app.task_transition_allowed()` for all 225 status pairs, so the two cannot
drift apart silently.

```mermaid
flowchart LR
  UI[React screens] --> SVC[services/]
  SVC --> BE{Backend adapter}
  BE -->|deployment| SB[(Supabase<br/>PostgREST + Auth + Storage)]
  BE -->|no credentials| PG[(PGlite in browser<br/>same migrations)]
  SB --> DB[(PostgreSQL<br/>RLS · triggers · engines)]
  PG --> DB2[(PostgreSQL WASM<br/>RLS · triggers · engines)]
```

Components never build SQL, never call an RPC directly and never decide a
business outcome. They call `services/`, which wraps database functions that
validate, authorise and audit server-side.

Further reading: [`docs/architecture.md`](docs/architecture.md) ·
[`docs/tier-engine.md`](docs/tier-engine.md) ·
[`docs/reliability-engine.md`](docs/reliability-engine.md) ·
[`docs/rls.md`](docs/rls.md) ·
[`docs/permissions.md`](docs/permissions.md) ·
[`docs/evidence-lifecycle.md`](docs/evidence-lifecycle.md) ·
[`docs/database.md`](docs/database.md) ·
[`docs/deployment.md`](docs/deployment.md) ·
[`docs/pilot-admin-guide.md`](docs/pilot-admin-guide.md) ·
[`docs/user-guide.md`](docs/user-guide.md) ·
[`docs/mobile.md`](docs/mobile.md) ·
[`docs/api.md`](docs/api.md)

---

## The seven pilot workflows

All seven work end to end and each has an acceptance test in
`packages/domain/src/testing/end-to-end.test.ts`.

1. **Task execution** — create → associate skills → assign (workload gate) →
   accept → progress → submit evidence → review → audited outcome.
2. **Skill validation** — an approved submission validates the associated
   Skills Atómicas and records why, with a link to the deciding validation.
3. **Tier review** — the engine runs, shows its full breakdown and the factors
   it deliberately ignored, notifies the person, and can be appealed.
4. **Non-Decision** — conflicting evidence produces a formal "we do not decide
   yet" state: no penalty, no Tier change, a human reviewer, a stated reason.
5. **Workload protection** — assignment is warned, then blocked; a block can
   only be passed with a written, audited override.
6. **Appeal** — an independent auditor is assigned; the original decision-maker
   cannot close it; a successful appeal reverses the decision and recalculates.
7. **Portable profile** — the person chooses what to share, gets an expiring
   link, and sees every access. Provenance labels travel with the data.

---

## Deployment

The pilot deploys to **Vercel** (web) and **Supabase** (database, auth,
storage, edge functions). See [`docs/deployment.md`](docs/deployment.md).

```bash
supabase link --project-ref <ref>
supabase db push                       # apply migrations
psql "$SUPABASE_DB_URL" -f supabase/seed/seed.sql   # optional demo data
supabase functions deploy ai-assistant # optional
vercel --prod
```

Copy `.env.example` to `.env.local` and fill in `VITE_SUPABASE_URL` and
`VITE_SUPABASE_ANON_KEY`. The anon key is safe in the browser: it only ever
grants what RLS allows. **The service-role key must never appear in frontend
code** — privileged work happens in `SECURITY DEFINER` functions and edge
functions.

---

## Testing

```bash
npm run test
```

145 tests run against a real PostgreSQL instance (PGlite), applying the actual
migrations — not a mock, not an ORM approximation.

| Suite | Covers |
|---|---|
| `tenancy-rls` (30) | Tenant isolation, RBAC, privilege escalation, invitations |
| `task-workflow` (20) | Task lifecycle, evidence versioning, convergence, workload |
| `decision-engines` (35) | Validation, Non-Decision, reliability, Tier safety, appeals |
| `domain-rules` (24) | SQL↔TypeScript parity, permissions, schemas, error mapping |
| `seed` (12) | Demo data realism, every dashboard, portable export |
| `end-to-end` (10) | The seven pilot workflows, start to finish |
| `components` (13) | Explainability rendering, accessibility, focus trapping |

---

## Current status

**Working and tested:** multi-tenant organisations with strict isolation;
authentication and onboarding; Skills Atómicas; tasks and assignments; evidence
with versioning and convergence scoring; the validation workflow including
second review; Non-Decision; the Reliability and Tier engines with full
explanations; workload protection; development plans; disputes and appeals;
audit logging; exports and share links; all five dashboards; pilot analytics;
notifications; PWA install and offline drafts; PT/EN.

**Deliberately not built for the first pilot** (documented in
[`docs/architecture.md`](docs/architecture.md#deliberate-limitations)):
live payment processing (the billing model exists, enforcement is flag-off),
email/push delivery (queued in an outbox, awaiting a provider), malware
scanning (integration point defined), PDF export (JSON/CSV work today),
and automatic legal or financial judgments — which the Manifesto forbids.

---

## Licence

Pilot software for the Manifesto de Braga. All demo data is fictional.
