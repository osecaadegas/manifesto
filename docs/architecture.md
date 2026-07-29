# Architecture

## Principle

The database is the source of truth for business rules. Row Level Security
policies and `SECURITY DEFINER` functions decide what may happen; the
TypeScript layer mirrors those rules only so the interface can anticipate an
outcome and explain it clearly.

This matters because the platform will grow a mobile client. Any rule enforced
only in React would be a rule the mobile app could bypass.

```mermaid
flowchart TB
  subgraph Clients
    W[Web PWA<br/>React 19]
    M[Future React Native]
  end
  subgraph Shared["Shared packages (no React, no DOM)"]
    D[domain: rules, permissions, schemas]
    T[types: domain vocabulary]
  end
  subgraph Server
    R[PostgREST<br/>public schema only]
    F[Edge Functions<br/>privileged work]
    S[Storage<br/>private, signed URLs]
  end
  DB[(PostgreSQL<br/>RLS · triggers · engines · audit)]

  W --> D
  M -.-> D
  W --> R
  M -.-> R
  R --> DB
  F --> DB
  S --> DB
```

## Layers

| Layer | Responsibility | Must never |
|---|---|---|
| `apps/web/src/screens` | Render, collect input, call services | Build SQL; decide outcomes; hardcode roles |
| `apps/web/src/services` | Typed wrappers over database functions | Contain business logic |
| `apps/web/src/lib/backend` | Adapter: Supabase or in-browser PGlite | Hold a service-role key |
| `packages/domain` | Permissions, lifecycle, schemas, scales | Import React or a DB driver |
| `packages/ui` | Accessible components | Know anything about the domain |
| `supabase/migrations` | Schema, RLS, engines, audit | — |

## Two backends, one contract

`Backend` (in `apps/web/src/lib/backend/types.ts`) has two implementations:

- **SupabaseBackend** — the deployment path. Uses only the anon key.
- **PGliteDemoBackend** — a real PostgreSQL compiled to WebAssembly, running in
  the browser, applying the identical migrations and seed.

The demo backend exists so the pilot can be installed, reviewed and demonstrated
before any credentials are provisioned, **without shipping mock data**. Demo
mode runs the real RLS policies, the real Tier engine and the real audit
triggers; it simply hosts the database in the tab. `readConfig()` selects the
implementation, treating placeholder values in `.env.example` as absent.

## Preventing rule drift

Some rules must exist in both SQL (enforcement) and TypeScript (anticipation).
The task lifecycle is the clearest example. A test iterates all 225
`(from, to)` status pairs and asserts that `TASK_TRANSITIONS` in
`packages/domain/src/task-lifecycle.ts` agrees with
`app.task_transition_allowed()` exactly. Adding a transition to one without the
other fails the build.

## Explainability as a data contract

Engines never return a bare number. `app.calculate_tier()` returns the tier,
the composite score, every factor with its normalised value and weight, the
confidence, the rule version, **the factors deliberately not considered**, and
any reasons a reduction was blocked. `ExplanationPanel` renders that structure
directly, so the arithmetic on screen is the arithmetic that ran.

## Versioned rules, immutable history

`tier_rule_versions` holds immutable rule snapshots. A Tier decision stores the
version that produced it, so changing the rules never rewrites past decisions.
`tier_history`, `reliability_events`, `audit_logs`, `evidence_versions`,
`skill_history`, `dispute_messages` and `dispute_resolutions` are append-only,
enforced by `app.forbid_mutation()` triggers that fire even for the table owner.

## Deliberate limitations

Chosen for the first pilot, with the data model already prepared:

- **No live payments.** Plans, subscriptions, entitlements and usage records
  exist; enforcement is behind `billing_enforcement` (off). Provider adapters
  can be added without touching business code.
- **No email or push delivery.** `notification_deliveries` is an outbox; rows
  queue until a provider is configured. In-app notifications work today.
- **No malware scanning.** `integration_connections` defines the integration
  point; file type and size are validated on both client and server.
- **No PDF export.** JSON and CSV work; the export payload is already
  structured for a PDF renderer.
- **No automatic legal or financial judgments.** The Manifesto forbids them.
  `dispute_resolutions.compensation_note` is a manual, human-entered field.
- **No opaque ML scoring.** The pilot uses a transparent rule engine by design.

## Scaling path

Indexes cover every tenant-scoped access path. Dashboards are single
round-trips returning JSON. Point-in-time metrics land in `pilot_metrics` so
trends survive later data changes. When read load grows, the `app.*_dashboard`
functions are the natural place for materialised views — no application change
required.
