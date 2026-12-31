---
id: BUG-147
type: bug
title: Review stays at Checking when a merged feature's branch is open in the project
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
created: 2026-12-30T20:00:00Z
history:
  - at: 2026-12-30T20:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-31T14:49:20Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-31T14:49:20Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** A feature is Done on main, and its branch is still the one open in the project. Its card on that
branch stays In Progress, so its review screen offers Approve, which stays off at "Checking…" until the project is
switched to main. Nothing merges wrongly.

## Acceptance criteria

- [x] The review screen of such a feature says that it is merged and what stays to do, not "Checking…"
- [x] The reason goes once the project is switched to main
- [x] A regression test fails before the fix

## Tasks

## Notes

- Found by reading the code during BUG-139, not seen in the app: `feature-refresh.ts` drops the facts of a feature that is
  settled, and without facts `featureApprovalOf` says "Checking…".
- Featra's own merge leaves a note on what stays to do; the review screen could show the same one.
- Fixed as the note above says. The review screen shows "Merged to main" and the note that Featra's own merge leaves.
- Tests: `feature-done-still-open.test.ts`, and `feature-end-still-open.test.tsx` for what the user sees.
