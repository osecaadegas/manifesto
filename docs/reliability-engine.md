# Reliability engine

An explainable index in the range 0–1. It is never a mysterious score: every
value carries its factors, its weights, its sample size and the events that
produced it.

Implementation: `app.calculate_reliability()` (pure) and
`app.recalculate_reliability()` (persists and writes the explanatory event).

## Formula

```
index = Σ (factor × weight)
```

## Pilot default weights

Marked as pilot defaults in `organisation_settings` and editable per
organisation. Editing them clears the `reliability_weights_are_pilot_defaults`
flag automatically, so nobody mistakes a tuned configuration for the default.

| Factor | Weight | Derived from |
|---|---|---|
| Quality | 30% | Reviewer's 1–5 score, falling back to approval rate |
| Completion consistency | 20% | Share of decisions that ended in approval |
| Punctuality | 15% | Share delivered before the deadline |
| Evidence integrity | 15% | Mean confidence of supporting evidence |
| Procedure compliance | 10% | Inverse of the correction-request rate |
| Long-term consistency | 10% | Approval rate over the last 90 days |

A database trigger rejects any weight set that does not sum to exactly 1.0.

## Absence of data is not poor performance

With no decisions on record the index is exactly **0.5** — a neutral starting
point, flagged `is_provisional`. A provisional index cannot justify a Tier
reduction. This is a Manifesto requirement, not a convenience: the platform
must never punish someone because information is missing.

Skill expiry follows the same principle. `app.expire_due_skills()` moves a
skill to `expired` and records why, but never touches the reliability index.

## Reliability events

Every change appends a row to `reliability_events` containing the previous
value, the new value, the difference, the triggering event, the full
calculation breakdown, the supporting validation and the rule version. The
table is append-only.

A meaningful drop (more than 2 points) notifies the person directly, with a
link to the explanation — they should never discover it by accident.

## Frozen during Non-Decision

`recalculate_reliability()` returns early when the person has an open
Non-Decision case. Nothing moves until a human resolves the case.

## Recalculated, never patched

When an appeal succeeds the platform does not apply a compensating adjustment.
It reverses the contested validation and recalculates the index from the
corrected history, so the resulting value is always a faithful function of the
record as it now stands.
