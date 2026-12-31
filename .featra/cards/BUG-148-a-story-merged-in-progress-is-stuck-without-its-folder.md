---
id: BUG-148
type: bug
title: A story merged while In Progress is stuck once its folder is gone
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
created: 2026-12-30T16:00:00Z
history:
  - at: 2026-12-30T16:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-31T20:55:14Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-31T20:55:14Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** Someone merges a story's pull request on GitHub while the story is still In Progress, and its folder is
then removed. Its card can't be moved, so the story can't be accepted and its feature never finishes, unless the
feature's branch is checked out.

## Acceptance criteria

- [x] The user can move such a story on from its card, whether or not its feature's branch is checked out
- [x] Its card says that it is already merged and what to do next
- [x] Its design review still has to be cleared before it reaches Acceptance
- [x] A regression test fails before the fix

## Tasks

## Notes

- **Way on today:** check out the feature's branch, then move the card there.
- `merged-review.ts` (`mergedNext`) offers a move only from the review stage, and from Acceptance to Done. `merged-move.ts`
  has the commit on the feature's branch.
- Found while fixing BUG-136, which covers a story merged while In Review.
