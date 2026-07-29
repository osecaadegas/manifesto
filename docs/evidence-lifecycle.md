# Evidence lifecycle

Evidence is the foundation of every decision, so it is treated as a permanent
record rather than mutable content.

```mermaid
flowchart LR
  U[Upload] --> H[SHA-256 in browser]
  H --> S[Storage object]
  S --> I[evidence_items]
  I --> V1[evidence_versions v1<br/>immutable]
  V1 -.correction.-> V2[evidence_versions v2<br/>original preserved]
  I --> C[Confidence recalculated]
  C --> D[Validation decision]
  D --> L[is_locked = true<br/>deletion refused]
```

## Rules

1. **Never overwritten.** A correction adds a version; v1 remains readable
   forever. `evidence_versions` is append-only.
2. **Never deleted once it supports a decision.** Recording a validation sets
   `is_locked` on all evidence for that submission; the delete trigger then
   refuses with an explanation rather than silently filtering the row out.
3. **Integrity is verifiable.** The SHA-256 is computed in the browser before
   upload and stored alongside the object, so tampering is detectable.
4. **Files are private.** The bucket is not public; access is via short-lived
   signed URLs, gated by the same rules that govern task visibility.
5. **Upload precedes the record.** The database row is only written after the
   file lands, so a row never claims a file that is not there.

## Evidence convergence

`app.calculate_evidence_confidence()` derives a confidence level from six
inputs, and always returns its own breakdown:

| Input | Weight | Rationale |
|---|---|---|
| Source diversity | 20% | Several kinds of source beat one |
| Independent sources | 20% | Sources not controlled by the person judged |
| Source reliability | 25% | Per-organisation index per source kind |
| Completeness | 20% | Mandatory requirements actually met |
| Freshness | 10% | Evidence captured long after the fact weighs less |
| Authenticity | 5% | Proportion carrying a verified hash |

**Any conflict caps the score at 0.45.** Suspect, quarantined or missing
evidence means the result can never read as `verified`, regardless of how
strong the rest looks.

Levels: `insufficient_evidence` → `low_confidence` → `medium_confidence` →
`high_confidence` → `verified`. The UI always pairs the level with the wording
*"a confidence level is not absolute certainty"*.

## Default source reliability

Seeded per organisation and editable:

| Source | Index | Independent |
|---|---|---|
| Independent auditor | 0.95 | yes |
| ERP integration | 0.90 | yes |
| Sensor or device | 0.88 | yes |
| System event | 0.85 | yes |
| Public record | 0.85 | yes |
| Customer confirmation | 0.80 | yes |
| Manager validation | 0.75 | no |
| Peer confirmation | 0.60 | no |
| Professional submission | 0.50 | no |

## Consequences for decisions

A rejection on `insufficient_evidence` is refused outright: the system opens a
Non-Decision case instead. A high-impact decision requires a second reviewer,
and if the two disagree the outcome is a Non-Decision, not the harsher of the
two verdicts.
