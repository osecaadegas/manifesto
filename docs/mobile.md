# Future mobile application guide

The backend and the shared packages are already structured for a React Native
client. Nothing in this section requires a rewrite.

## What is reusable as-is

| Package | Reuse | Why |
|---|---|---|
| `@manifesto/types` | 100% | Pure types, no runtime dependency |
| `@manifesto/domain` | 100% | Rules, permissions, Zod schemas — no React, no DOM |
| `@manifesto/config` | 100% | Environment parsing |
| `apps/web/src/services` | ~95% | Only the backend import changes |
| `@manifesto/ui` | 0% | Web components; RN needs its own primitives |

## Building the client

1. **Implement the `Backend` interface** for React Native. `supabase-js` works
   there; substitute `AsyncStorage` for session persistence and
   `expo-file-system` for uploads.
2. **Copy the service layer.** It depends only on the `Backend` contract.
3. **Rebuild the UI** with React Native primitives, reusing every rule from
   `@manifesto/domain` — permissions, task lifecycle, scales, schemas.

## Already prepared server-side

- **Camera evidence.** `add_evidence` accepts a storage path, MIME type, size,
  SHA-256 and `captured_at`. The web app already computes the hash client-side;
  RN does the same with `expo-crypto`.
- **Push notifications.** `notification_deliveries` queues `push` rows whenever
  the user has enabled that channel and the `push_notifications` flag is on.
  Add a worker that drains the queue.
- **Deep links.** `notifications.action_path` stores routes such as
  `/tasks/<id>`, usable directly by a linking configuration.
- **Offline drafts.** `apps/web/src/lib/offline-drafts.ts` is the reference
  implementation; the rule to preserve is that **a draft is never presented as
  submitted** until the server confirms it.
- **Single round-trip screens.** The `*_dashboard` functions return a whole
  screen as JSON, which matters on mobile networks.

## Rules the mobile client must honour

These are enforced by the database, so a client cannot break them — but the
interface should reflect them rather than surprise the user:

1. Never show a draft as submitted before server confirmation.
2. Always show evidence confidence with its disclaimer.
3. Always offer the explanation next to any score.
4. Always offer the appeal route next to any decision.
5. Never cache a Tier or Reliability value as authoritative — refetch it.
6. Never store evidence only on the device.

## Suggested first scope

Field workers benefit most from mobile. A useful v1 is: my tasks, task detail,
capture evidence, submit, notifications, and my Tier explanation. Validation,
disputes and analytics can stay on the web initially.
