---
id: BUG-67
type: bug
title: The design review end-to-end test can miss its feature branch on Windows
status: Acceptance
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
created: 2026-12-13T05:20:00Z
history:
  - at: 2026-12-13T05:20:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-14T15:00:00Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-14T19:00:00Z
    field: status
    from: In Progress
    to: Acceptance
    by: dev-lead
---

## Description

The design review end-to-end test can fail on Windows because the feature's branch doesn't exist yet when the test
first looks for it.

## Acceptance criteria

- [ ] The cause is found: either the app is slow to create the feature branch, or the test checks before the app says
      the branch is made.
- [x] A regression test that reproduces it fails before the fix, and the fix doesn't raise a wait.

## Notes

- Seen in CI on PR #140 (run 49068928689, E2E Windows) at a commit that only changed a card; the same code had passed
  every job just before. `design-review.spec.ts:61`: the poll for `feature/2-shaping` in `git branch` got only "main"
  after 5 s.
- Cause (decisions.md, BUG-67): the app was slow, not the test. Start had not answered about 9 s after its click, with
  no stall and nothing slow logged. Before it made the branch, Start waited for its temporary index to be removed, and
  Windows can hold that file for up to about 21 s, or fail the Start. A 165-test Windows soak didn't reproduce the slow
  run, so this cause is found by elimination. AC1 is left unticked because no test can prove it.
- Fix: the temporary index is removed in the background, so the branch is made and Start answers at once. Regression
  tests are in server `feature-start-held-index.test.ts`. Both failed on the old code: one timed out, and one got
  EBUSY "nothing was changed".