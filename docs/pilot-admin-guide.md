# Pilot administrator guide

For whoever runs the Cliente Zero pilot with a real organisation.

## Before the first day

1. **Deploy** — follow `docs/deployment.md`.
2. **Create the organisation** — sign up as the owner, then create it.
3. **Set the workload thresholds first.** The defaults (180/200/220 h per
   month) are placeholders. Replace them with values that match the
   jurisdiction, the collective agreement and the contracts in force. They are
   presented in the product as *organisational* limits, never legal ones —
   keep that true.
4. **Review the reliability weights** with the people who will be measured. If
   punctuality matters less than quality in this operation, say so in the
   weights rather than in a meeting.
5. **Create the structure** — departments, teams, locations.
6. **Build the skill catalogue.** This is the highest-leverage setup work. A
   Skill Atómica must be small, specific and verifiable: *"operate a reach
   truck safely"*, not *"good with machinery"*. Aim for 15–30 to start.
7. **Appoint at least two auditors.** With fewer than two, a conflict of
   interest leaves no independent reviewer and cases fall into Non-Decision.
8. **Invite people** — assign roles at invitation time.

## Pilot groups

Create a **pilot group** and a **control group** under Analytics before you
begin. The control group is entered manually and is not evaluated by the
platform; comparing the two is what makes the 12–18 month validation
meaningful.

## What to watch monthly

| Indicator | Healthy | Investigate if |
|---|---|---|
| Task completion rate | rising, then stable | falls sharply |
| Time to validate | hours, not weeks | grows steadily → reviewers overloaded |
| Correction rate | 10–25% | very low (rubber-stamping) or very high (unclear tasks) |
| Dispute rate | low but **not zero** | zero for months — people may not feel safe contesting |
| Decisions reversed by humans | some, always | zero — the review layer may be a formality |
| Non-Decision cases | a handful | many → evidence requirements are unclear |
| Workload violations | trending down | rising → planning problem, not a people problem |
| High-confidence decisions | rising | falling → evidence quality is degrading |

**A dispute rate of zero is a warning sign, not a success.** It usually means
people do not believe contesting is safe or worthwhile.

## Ethical guardrails

- **Never present a Tier as a judgment of a person.** It is a reading of
  recorded evidence at a point in time, and it is appealable.
- **Do not use Tier for pay or dismissal during the pilot.** The model is being
  validated; it is not yet evidence for irreversible decisions.
- **Investigate every blocked reduction.** The system refusing to lower someone
  is information about your data, not an obstacle to route around.
- **Read the override log.** Frequent workload overrides mean the thresholds
  are wrong or the staffing is.
- **Let people export their history** at any time, including on exit. It is
  theirs.

## Support mode

Platform administrators can impersonate a user for support, but must record a
written reason, and every action is tagged with `impersonated_by` in the audit
log. **The affected user can always see when their account was accessed this
way** — by policy, not by convention.

## Monthly checklist

- [ ] Review Non-Decision cases — none should sit open indefinitely
- [ ] Review workload overrides and the justifications given
- [ ] Check no auditor is reviewing cases they are connected to
- [ ] Export the KPI CSV and compare pilot against control
- [ ] Ask two or three people whether the explanations make sense to them
- [ ] Confirm the audit log has no unexplained gaps
