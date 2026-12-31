---
id: BUG-139
type: bug
title: Approve stays off with "Checking…" for a feature brought to main by hand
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
created: 2026-12-29T20:00:00Z
history:
  - at: 2026-12-29T20:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-31T00:13:49Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-31T00:13:49Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Medium priority.** A healthy feature that was fast-forwarded to main by hand, without a pull request, can't be approved.
Its review screen keeps Approve off and says "Checking…", and nothing there finishes it.

To reproduce:

1. Take a feature with all of its stories done, not accepted yet, and without a pull request.
2. Push its branch to main by hand, and pull.
3. Open its review screen.

## Acceptance criteria

- [x] The review screen offers a way to finish such a feature, and says what it does
- [x] The feature doesn't become Done without the user's Accept
- [x] A regression test fails before the fix

## Tasks

## Notes

- Found by the last review of PR #202 (BUG-124). It is older than that PR.
- Once an Accept is on the feature's branch, the feature can go on to Done. Changed on purpose since: it waits for one
  click also then, as its work can be gone from main without a sign. The review screen asks the user to check.
- Approve now says that main already has the work, and marks the feature Done. It doesn't wait for checks, as with a pull
  request that was merged on GitHub.
- Tests: `feature-main-by-hand.test.ts`.
- Approve waits while GitHub is needed, has more commits on the branch, or has the feature Done already. A PR's own rules
  hold until main on GitHub has the work. Main is fetched before the feature is marked Done, and must still have it.
  Tests: `feature-main-by-hand-waits.test.ts`.
