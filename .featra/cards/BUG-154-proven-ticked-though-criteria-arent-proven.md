---
id: BUG-154
type: bug
title: Proven has a tick on an accepted story whose criteria aren't proven
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: null
pr: null
created: 2026-12-31T16:00:00Z
history:
  - at: 2026-12-31T16:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2027-01-01T14:47:37Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2027-01-01T14:47:37Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** The card of an accepted story shows a green tick at Proven, right above "Not proven: 2 not run yet" and
"0 of 2 proven". The steps count as reached up to the highest one, and Accepted comes after Proven.

The user decided: Proven stays empty until every criterion has a passing test, also after Accept. Verified already does so
since BUG-140.

## Acceptance criteria

- [x] On an accepted story or bug, Proven is empty as long as a criterion has no passing test, before and after the merge and once Done
- [x] The card, the marks in its Work row and their text for screen readers agree with "Not proven" and the count
- [x] Proven is reached once every criterion's test has passed
- [x] What makes a story Done and Mark done anyway stay as they are, and no card on disk is rewritten
- [x] A regression test fails before the fix

## Tasks

## Notes

- One rule, `lacksProof` in `evidence-ladder.ts`, decides the sentence and the empty step from the count on the card
  (ADR 0054).
- A criterion without a linked test counts as not proven, as the card says ("1 with no linked test"). A story without
  criteria keeps its tick once accepted: nothing on its card says that it isn't proven.
- The Work row's tooltip already says "Accepted · 0 of 2 proven" and stays as it is.
- Tests: `verified-in-review.test.ts` (work-format), `card-evidence.test.tsx`, and the `merged-unchecked.spec.ts` journey.
