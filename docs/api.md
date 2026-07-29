# API and service reference

The client never writes business tables directly. Every mutation goes through a
database function that validates, authorises and audits — so the same rules
apply to the web app, an edge function or a future mobile client.

## Service layer

`apps/web/src/services/index.ts` groups typed wrappers:

| Group | Key operations |
|---|---|
| `dashboards` | `professional`, `manager`, `auditor`, `organisation`, `platform` |
| `tasks` | `list`, `get`, `getForManagement`, `create`, `assign`, `accept`, `updateProgress`, `submit`, `setSkills` |
| `evidence` | `listForTask`, `versions`, `hashFile`, `add`, `getSignedUrl` |
| `validations` | `forTask`, `review`, `secondReview`, `openNonDecision` |
| `skills` | `catalogue`, `forUser`, `history`, `create`, `declare` |
| `tier` | `current`, `history`, `preview`, `runReview`, `override` |
| `reliability` | `current`, `events` |
| `workload` | `snapshot`, `check`, `alerts`, `logHours` |
| `disputes` | `list`, `get`, `messages`, `open`, `addMessage`, `declareConflict`, `resolve` |
| `development` | `plans`, `items`, `suggestions`, `createPlan` |
| `portability` | `requestExport`, `createShareLink`, `resolveShareLink`, `revokeShareLink` |
| `organisations` | `create`, `settings`, `members`, `invite`, `changeRole` |
| `analytics` | `kpis`, `pilotGroups` |
| `audit` | `list` |

## Mutating RPCs

| Function | Guarantees |
|---|---|
| `create_organisation(name, …)` | Creates org + owner membership + settings + pilot subscription |
| `invite_member(org, email, role, …)` | Managers cannot mint owners/auditors; returns a one-time token |
| `accept_invitation(token)` | Token hashed at rest; single use; email must match |
| `change_member_role(id, role, reason)` | Owner only; reason ≥ 5 chars; audited |
| `assign_task(task, user, …)` | Workload gate; a block returns a refusal *and keeps the record* |
| `accept_task(task)` | Assignee only |
| `submit_task(task, …)` | Assignee only; links evidence; recomputes confidence |
| `add_evidence(…)` | New item or new version; original always preserved |
| `review_submission(…)` | Explanation ≥ 10 chars; no self-review; locks evidence |
| `second_review(…)` | Must be a different person; disagreement ⇒ Non-Decision |
| `open_non_decision(…)` | Reviewers only; assigns an auditor; notifies the subject |
| `run_tier_review(org, user)` | Applies safety rules; may record `blocked` |
| `override_tier(…)` | Owner only; justification ≥ 20 chars; audited |
| `open_dispute(…)` | Assigns an independent auditor; freezes Tier movement |
| `resolve_dispute(…)` | Not claimant, not respondent, no declared conflict |
| `request_export(…)` | Labels provenance on every claim |
| `create_share_link(…)` | Expiring, revocable, access-logged |
| `resolve_share_link(token)` | Anonymous; token is the credential |

### Notable return contract

`assign_task` returns `(assignment_id, workload_level, workload_message,
override_id)`. When the workload gate blocks, `assignment_id` is **null** and
the function returns normally rather than raising — raising would roll back the
`workload_alerts` row and the audit entry that record the refused attempt. The
service layer converts this into a typed `WorkloadBlockedError`, which the UI
turns into the override dialog.

## Read models

`professional_dashboard`, `manager_dashboard`, `auditor_dashboard`,
`organisation_dashboard`, `platform_dashboard`, `workload_snapshot`,
`check_workload_for_assignment`, `calculate_tier`, `calculate_reliability`,
`calculate_evidence_confidence`, `suggest_development`, `pilot_kpis`,
`effective_entitlements`.

Each returns a complete screen in one round-trip. The `calculate_*` functions
are pure: they compute and explain, and write nothing.

## Error handling

`toAppError()` maps SQLSTATE codes onto typed errors and preserves the
database's Portuguese message, which is written for the end user:

| SQLSTATE | AppError |
|---|---|
| `42501` insufficient_privilege | `forbidden` |
| `23514` check_violation | `validation_failed` |
| `23505` unique_violation | `conflict` |
| `P0002` no_data_found | `not_found` |
| `23001` restrict_violation | `forbidden` (append-only guard) |

Failures are never swallowed: errors surface as toasts that persist until
dismissed.
