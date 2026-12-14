---
id: BUG-68
type: bug
title: A feature's records can be lost when its checkout is removed
status: New
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
created: 2026-12-14T12:00:00Z
history:
  - at: 2026-12-14T12:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

Some feature records are written to the feature card without being committed. Where the feature branch is checked out
in another worktree, the write only leaves an uncommitted edit there. If that worktree is removed, the record is lost.
For example, the Dev Lead marks changes handled, the worktree is removed, and the changes show as still open.

## Acceptance criteria

- [ ] An Accept recorded after a failed merge, handled, dismissed or asked changes, and the Dev Lead's summary all land
      on the feature branch even when it is checked out in another worktree.
- [ ] A regression test that removes that worktree after the write fails before the fix.

## Notes

- Found in the review of BUG-66, which fixed the same thing for UAT writes by committing with `commitFeature` (ADR 0063
  and 0064).
- Callers still using `writeFeature`: `feature-accept.ts:51`, `feature-changes.ts:87` and `:109`,
  `feature-summary.ts:53`.
