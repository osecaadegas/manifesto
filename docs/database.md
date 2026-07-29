# Database schema

69 tables across 23 ordered migrations. UUID primary keys, `created_at` /
`updated_at` everywhere, `organisation_id` on every tenant-scoped table.

Apply with `supabase db push`, or read `supabase/migrations/` in order.

## Migration map

| File | Contents |
|---|---|
| `0001_foundation` | Extensions, enums, `touch_updated_at`, `forbid_mutation`, `current_user_id` |
| `0002_tenancy` | Organisations, memberships, departments, teams, settings, schedules |
| `0003_tenancy_rls` | RLS policies, column grants, privilege guards |
| `0004_audit` | `audit_logs`, `security_events`, impersonation, `write_audit` |
| `0005_tenancy_rpc` | Organisation creation, invitations, role changes, onboarding |
| `0006_billing` | Plans, entitlements, subscriptions, usage, feature flags |
| `0007_skills` | Skills Atómicas, prerequisites, professional skills, history |
| `0008_tasks` | Templates, tasks, assignments, dependencies, lifecycle guard |
| `0009_evidence` | Sources, submissions, items, versions, convergence scoring |
| `0010_workload` | Entries, limits, alerts, overrides, snapshot and gate |
| `0011_notifications` | Notifications, preferences, delivery outbox |
| `0012_task_rpc` | `assign_task`, `accept_task`, `submit_task`, `add_evidence` |
| `0013_validation` | Validations, requirements, Non-Decision, second review |
| `0014_reliability` | Scores, events, calculation |
| `0015_tier` | Rules, versions, scores, history, engine, override |
| `0016_disputes` | Disputes, participants, messages, evidence, resolutions |
| `0017_development` | Mentors, plans, items, advisory suggestions |
| `0018_portability` | Exports, share links, access log, consent, deletion requests |
| `0019_analytics_ai` | Pilot groups, metrics, KPIs, AI log, integrations |
| `0020_dashboard_views` | Read models for all five dashboards |
| `0021_task_skills_rpc` | `set_task_skills` |
| `0022_storage` | Evidence bucket and signed-URL gates |
| `0023_api_surface` | PostgREST wrappers, notification defaults, daily job |

## Core relationships

```mermaid
erDiagram
  organisations ||--o{ organisation_memberships : has
  organisations ||--o{ tasks : owns
  profiles ||--o{ organisation_memberships : holds
  tasks ||--o{ task_assignments : "assigned to"
  tasks ||--o{ task_skills : demonstrates
  tasks ||--o{ submissions : receives
  submissions ||--o{ evidence_items : supported_by
  evidence_items ||--o{ evidence_versions : versioned_as
  submissions ||--o{ validations : judged_by
  validations ||--o{ skill_history : validates
  validations ||--o{ reliability_events : affects
  profiles ||--o| tier_scores : has
  tier_scores ||--o{ tier_history : recorded_in
  validations ||--o{ disputes : contested_by
  disputes ||--o| dispute_resolutions : resolved_by
```

## Append-only tables

Guarded by `app.forbid_mutation()`, which raises on UPDATE and DELETE:

`audit_logs` · `security_events` · `evidence_versions` · `skill_history` ·
`task_status_history` · `reliability_events` · `tier_history` ·
`tier_rule_versions` · `workload_overrides` · `dispute_messages` ·
`dispute_resolutions` · `consent_records` · `ai_interactions` ·
`share_link_accesses`

`validations` is partially immutable: only the second-review and reversal
columns may change; altering a recorded decision raises.

## Key constraints

- `organisation_settings`: reliability weights must sum to 1.0; workload
  thresholds must be ordered warning ≤ critical ≤ block.
- `tasks`: `due_at ≥ starts_at`; `max_hours ≥ estimated_hours`.
- `workload_overrides`: justification ≥ 20 characters.
- `validations`: explanation ≥ 10 characters.
- `disputes`: reason ≥ 20 characters.
- `impersonation_sessions`: reason ≥ 10 characters.
- `skills`: global skills have no `organisation_id`; organisation skills must.
