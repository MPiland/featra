---
id: BUG-132
type: bug
title: Two restart tests fail when file watching is slow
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
created: 2026-12-29T07:25:00Z
history:
  - at: 2026-12-29T07:25:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-29T17:44:05Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-29T17:44:05Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority, tests only.** Two tests in `packages/server/test/auto-merge-restart.test.ts` depend on fast file watching
and can fail now and then on a slow CI machine: the rebase notice, and the deleted branch whose notices are expected to be
empty.

## Acceptance criteria

- [x] All tests in the file pass with file watching delayed by 300 ms
- [x] No assertion is weakened, removed or reordered, and no wait is raised

## Tasks

## Notes

- With the delay, the tests fail at lines 82 and 235 (at fe5912d3). The same cause was fixed for three other checks in
  that file in PR #201, with `until`.
- Found by the review of PR #201.
- **Fix:** both tests first wait, with `until`, for the watches to know that no folder has the story's branch. All 14
  tests in the file passed with every watch event 300 ms late.
