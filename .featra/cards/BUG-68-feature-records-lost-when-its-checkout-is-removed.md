---
id: BUG-68
type: bug
title: A feature's records can be lost when its checkout is removed
status: Done
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-68-feature-records
pr: "161"
created: 2026-12-14T12:00:00Z
history:
  - at: 2026-12-14T12:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-20T12:00:00Z
    field: status
    from: New
    to: In Progress
    by: session:bug-68
  - at: 2026-12-21T03:11:03Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-21T03:11:03Z
    field: status
    from: In Progress
    to: Done
    by: user
---

## Description

Some feature records are written to the feature card without being committed. Where the feature branch is checked out
in another worktree, the write only leaves an uncommitted edit there. If that worktree is removed, the record is lost.
For example, the Dev Lead marks changes handled, the worktree is removed, and the changes show as still open.

## Acceptance criteria

- [x] An Accept recorded after a failed merge, handled, dismissed or asked changes, and the Dev Lead's summary all land on the feature branch even when it is checked out in another worktree.
- [x] A regression test that removes that worktree after the write fails before the fix.

## Tasks

## Notes

- Found in the review of BUG-66, which fixed the same thing for UAT writes by committing with `commitFeature` (ADR 0063
  and 0064).
- Callers still using `writeFeature`: `feature-accept.ts:51`, `feature-changes.ts:87` and `:109`,
  `feature-summary.ts:53`.
- Fixed: those four writes now use `commitFeature`, so where the branch is checked out the card is committed there.
- Both criteria proved by `packages/server/test/feature-records-checkout.test.ts`: each record is made with the branch
  checked out in a worktree, the worktree is clean and removed, and the record is on the branch. Before the fix all 5
  tests failed with the card left modified in the worktree.
- The feature PR's record (`feature-pr.ts`) still uses `writeFeature` outside UAT, as ADR 0063 chose; a lost PR record
  is found again by Create PR. See decisions.md.
- Review fixes (PR #161): the same test file now covers a commit git refuses. Nothing is recorded, the checkout's card
  is put back, and the caller hears why. A mutation check shows these tests fail without the restore or the throw.
