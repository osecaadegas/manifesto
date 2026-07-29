# Permission matrix

Defined once in `packages/domain/src/permissions.ts` and mirrored by RLS. No
component ever hardcodes a role: screens ask `session.can('permission')` and
navigation is derived from the same model.

Legend: ● granted · ○ own records only

| Permission | Professional | Manager | Auditor | Mentor | Owner |
|---|:--:|:--:|:--:|:--:|:--:|
| **Tasks** |
| View own / team tasks | ● | ● | ● | ● | ● |
| View all tasks | | ● | ● | | ● |
| Create / update tasks | | ● | | | ● |
| Assign tasks | | ● | | | ● |
| Accept / submit | ● | ● | | | ● |
| **Evidence** |
| Upload | ● | ● | ● | | ● |
| View all | | ● | ● | | ● |
| **Validation** |
| Review submissions | | ● | ● | | ● |
| Second review | | ● | ● | | ● |
| Open Non-Decision | | ● | ● | | ● |
| Resolve Non-Decision | | | ● | | ● |
| **Tier & reliability** |
| View own | ● | ● | ● | ● | ● |
| View others | | ● | ● | ● | ● |
| Run Tier review | | ● | | | ● |
| Manual Tier override | | | | | ● |
| **Workload** |
| View own | ● | ● | | | ● |
| View team | | ● | ● | | ● |
| Override limit | | ● | | | ● |
| Manage limits | | | | | ● |
| **Disputes** |
| Open a dispute | ● | ● | | | ● |
| Participate | ● | ● | ● | | ● |
| Independent review | | | ● | | |
| Resolve | | | ● | | ● |
| **Development** |
| View own plan | ● | ● | | ● | ● |
| View mentees | | | | ● | |
| Manage plans | | ● | | ● | ● |
| **Organisation** |
| View analytics | | ● | ● | | ● |
| Manage members / roles | | | | | ● |
| Manage structure | | ● | | | ● |
| Manage Tier rules | | | | | ● |
| Manage billing | | | | | ● |
| **Audit** |
| View own actions | ● | ● | ● | ● | ● |
| View organisation trail | | | ● | | ● |

Platform super admins hold every permission, and every action they take under
support impersonation is tagged in `audit_logs.impersonated_by`.

## Separation of duties

Independent of role, because they depend on *who you are relative to the
record*. Enforced in the database and mirrored in `SEPARATION_OF_DUTIES`:

- Nobody validates their own submission.
- A second review must come from a different person than the first.
- The author of a contested decision cannot close the appeal.
- A claimant cannot decide their own appeal.
- A reviewer who declares a conflict of interest is replaced; if no
  replacement exists the case becomes a Non-Decision.
- A manager may not invite owners or auditors — only an owner may.
- An organisation must always keep at least one active owner.
