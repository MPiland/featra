---
id: BUG-139
type: bug
title: 'Approve stays off with "Checking…" for a feature brought to main by hand'
status: New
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
---

## Description

**Medium priority.** A healthy feature that was fast-forwarded to main by hand, without a pull request, can't be approved.
Its review screen keeps Approve off and says "Checking…", and nothing there finishes it.

To reproduce:

1. Take a feature with all of its stories done, not accepted yet, and without a pull request.
2. Push its branch to main by hand, and pull.
3. Open its review screen.

## Acceptance criteria

- [ ] The review screen offers a way to finish such a feature, and says what it does
- [ ] The feature doesn't become Done without the user's Accept
- [ ] A regression test fails before the fix

## Tasks

## Notes

- Found by the last review of PR #202 (BUG-124). It is older than that PR.
- Once an Accept is on the feature's branch, the feature can go on to Done.
