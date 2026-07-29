# Row Level Security

Default deny. Every business table has RLS enabled *and* forced, so even the
table owner is subject to policy — a test cannot pass by accident through
ownership privileges.

## Helper functions

Policies are built on `SECURITY DEFINER` helpers with a pinned `search_path`,
so a policy can read membership without recursing into that table's own
policies.

| Function | Answers |
|---|---|
| `app.current_user_id()` | Who is calling? (verified JWT, never client input) |
| `app.is_platform_admin()` | Platform administrator? |
| `app.is_member(org)` | Active member of this organisation? |
| `app.has_role(org, roles[])` | Holds any of these roles here? |
| `app.is_org_admin(org)` | Organisation owner? |
| `app.is_reviewer(org)` | May review work (owner, manager, auditor)? |
| `app.can_view_task(task, org, team)` | Assignee, team member, or reviewer? |
| `app.is_privileged_context()` | Running as service role / migration? |

## Detecting privileged context — a real bug

The first implementation guarded privilege columns with
`session_user <> 'postgres'`. **This was wrong and exploitable.** Under
`SET ROLE` — which is exactly how PostgREST runs requests — `session_user`
remains the connection user (`authenticator` on Supabase, `postgres` locally)
regardless of the role actually in effect. The guard never fired, and a
professional could set `is_platform_admin = true` on their own profile, which
then leaked the entire organisation audit log.

The fix uses `current_user`, which does follow `SET ROLE`:

```sql
create or replace function app.is_privileged_context()
returns boolean language sql stable as $$
  select current_user not in ('authenticated', 'anon');
$$;
```

Caught by `tenancy-rls.test.ts` → "a user cannot promote themselves to platform
admin". Two tests now cover it: one for the column grant, one for the trigger.

## Defence in depth on privilege columns

`profiles` grants `UPDATE` **column by column**. `is_platform_admin` and
`technical_id` are simply not in the grant, so a client statement targeting
them is refused before any policy or trigger runs. The trigger remains as a
second layer, in case a future migration widens the grant by mistake — and a
test verifies that second layer by temporarily granting the column.

The same pattern protects `tasks.manager_notes`: professionals have no column
grant for it, and managers read it through the `tasks_management` view.

## Visibility summary

| Table | Read |
|---|---|
| `profiles` | Self, colleagues sharing an organisation, platform admin |
| `organisations` | Active members only |
| `tasks` | Assignees, their team, reviewers. Drafts: reviewers only |
| `submissions` | Author, assignees, reviewers |
| `evidence_items` | Uploader, assignees, reviewers (subject to `visibility`) |
| `validations` | Reviewer, the person judged, reviewers |
| `tier_scores` / `tier_history` | Self, managers, auditors, mentors |
| `reliability_*` | Self, managers, auditors |
| `disputes` | Claimant, respondent, assigned reviewer, owners, auditors |
| `dispute_messages` | Participants; internal notes to reviewers only |
| `audit_logs` | Owners and auditors; plus your own actions, always |
| `notifications` | Strictly the recipient |
| `workload_*` | Self, managers, auditors |

## Anonymous access

`anon` holds `SELECT` on the main tables but no policy grants it rows, so a
signed-out request returns an empty set rather than a raw `permission denied`.
RLS stays the single point of enforcement, and error messages never reveal
whether a record exists.

The one deliberate exception is `public.resolve_share_link(token)`, which is
`SECURITY DEFINER` and callable anonymously: the token *is* the credential. It
validates expiry, revocation and view limits, and logs every access.

## Testing

`tenancy-rls.test.ts` (30 tests) runs as real Postgres roles via
`set local role authenticated` with the user id injected the same way Supabase
injects a JWT. It verifies isolation, RBAC, privilege escalation, the last-owner
guard, invitation security and audit immutability.
