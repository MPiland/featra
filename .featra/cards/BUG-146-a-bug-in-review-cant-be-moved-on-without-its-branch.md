---
id: BUG-146
type: bug
title: A bug In Review can't be moved on while its feature's branch isn't checked out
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
created: 2026-12-30T12:00:00Z
history:
  - at: 2026-12-30T12:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-31T20:55:13Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-31T20:55:13Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** A bug's card lives on its feature's branch. While no folder has that branch checked out, the user can accept the bug in
Acceptance, but can't move it there from In Review: the card is read-only and says to switch the project to the branch.

## Acceptance criteria

- [x] The user can move a bug that is In Review on to Acceptance from its card, wherever its feature's branch is
- [x] The move is saved on the feature's branch, and Accept then works
- [x] A regression test fails before the fix

## Tasks

## Notes

- **This comes from reading the code, not from a run.** Reproduce it first.
- BUG-136 did the same for a story merged while In Review: `merged-move.ts` in the server, `movesOnBranch` in work-format.
- Split from BUG-136 on 2026-12-30.
