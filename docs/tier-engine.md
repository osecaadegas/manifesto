# Tier engine

Transparent, rule-based and versioned. No machine learning in the first pilot:
every Tier decision must be reproducible by hand from the numbers shown on
screen.

Implementation: `app.calculate_tier()` (pure, explains itself) and
`public.run_tier_review()` (applies the result, subject to safety rules).

## Tiers

| Tier | Name | Meaning |
|---|---|---|
| A | Specialists of Excellence | Technical reference, full autonomy, cross-cutting impact |
| B | High-Cadence Professionals | Consistent high-quality delivery in demanding contexts |
| C | Consolidated Operational Execution | Proven command of the core tasks of the role |
| D | Functional Operators | Autonomous execution of essential tasks |
| E | Integration and Development | Integrating, or building up competencies |
| F | Reallocation or Recovery | Support, accompaniment and recovery protocol |

Sublevels `++ + (none) -` mark position inside the band between one threshold
and the next.

## Calculation

```
composite = Σ (factor_normalised × weight)
```

| Factor | Weight | Normalisation |
|---|---|---|
| Validated skills | 25% | `(validated + advanced × 1.5) / 12`, capped at 1 |
| Reliability Index | 30% | Used directly (already 0–1) |
| Quality consistency | 15% | `(mean reviewer score − 1) / 4` |
| Task difficulty | 10% | `mean difficulty / 5` |
| Evidence confidence | 10% | Mean confidence of the decisions considered |
| Long-term performance | 10% | `min(decisions, 10) / 10` |

A tier is awarded only when **all three** of its thresholds are met: composite
score, validated skill count, and minimum reliability. Thresholds live in
`tier_rule_versions.definition`, not in code.

## Factors deliberately excluded

Stored in the rule version and displayed with every decision:

- Age, gender, nationality or any personal characteristic
- Length of service on its own
- Opinions not supported by evidence
- Data from tasks with unresolved disputes

## Safety rules (section 15)

Enforced in `run_tier_review`, which records a `blocked` movement instead of
applying a reduction when any of these hold:

1. **Unresolved dispute** — a reduction cannot land while the person is
   contesting a decision.
2. **Open Non-Decision case** — the same.
3. **Insufficient history** — fewer than 5 recorded decisions.
4. **Provisional reliability** — the index is not yet conclusive.
5. **Low evidence confidence** — `insufficient_evidence` or `low_confidence`.

A blocked reduction is still written to `tier_history`, with the reasons, so
the person can see the system considered a drop and why it refused to apply it.
The UI surfaces this as a positive notice rather than hiding it.

### The entry floor

A professional with no history calculates to a very low composite score. Left
alone, the engine would place them in **Tier F — Reallocation or Recovery**,
which would punish someone merely for being new. The engine therefore floors
anyone below the reduction-history threshold at **Tier E — Integration and
Development**, which is precisely what that tier exists for.

*This was found by a test, not by review:* the appeal test expected a restored
Tier of E and got F. Regression test: `decision-engines.test.ts` →
"never places a newcomer in the recovery tier for lack of data".

## Manual override

`public.override_tier()` requires organisation-owner rights and a written
justification of at least 20 characters. It is recorded in `tier_history` with
`is_manual_override = true` and mirrored into `audit_logs`. Managers cannot
override; only owners can.

## Appeals

Any `tier_history` entry can be contested. A successful appeal restores the
previous Tier and writes a **new** `reversal` entry — the contested entry is
never edited, because the record of what was originally decided is itself
evidence.

## Changing the rules

Insert a new row into `tier_rule_versions` with a new `version` label. Existing
decisions keep pointing at the version that produced them. Rule versions are
immutable: `app.forbid_mutation()` rejects UPDATE and DELETE.
