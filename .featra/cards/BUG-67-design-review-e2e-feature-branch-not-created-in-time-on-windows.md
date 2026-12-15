---
id: BUG-67
type: bug
title: The design review end-to-end test can miss its feature branch on Windows
status: Done
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: null
pr: null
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
  - at: 2026-12-15T00:28:21Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-15T00:28:21Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

The design review end-to-end test can fail on Windows because the feature's branch doesn't exist yet when the test
first looks for it.

## Acceptance criteria

- [x] Removing the temporary index no longer holds up Start, and the other waits before the branch (the wait behind other card writes, and each step, queued scans included) are timed in the log when slow. Which wait made the failing run slow moved to BUG-73.
- [x] A regression test that reproduces it fails before the fix, and the fix doesn't raise a wait.

## Tasks

## Notes

- Seen in CI on PR #140 (run 49068928689, E2E Windows) at a commit that only changed a card; the same code had passed
  every job just before. `design-review.spec.ts:61`: the poll for `feature/2-shaping` in `git branch` got only "main"
  after 5 s.
- Cause (decisions.md, BUG-67): the app was slow, not the test. Start had not answered about 9 s after its click, with
  no stall and nothing slow logged. Three silent waits before the branch fit that:
  - Its temporary index being removed, which Windows can hold for up to about 21 s, or fail the Start. This is fixed.
  - The card lane: that Start got it when Approve answered is inferred, and about 15 lane users could hold it.
  - Queued scans: `scanDir` waits behind a running scan, and a scan under 1 s isn't logged.
  A 165-test Windows soak didn't reproduce the slow run. The new step timings cover all three waits, so a repeat will
  settle which one it was. AC1 was reworded to what was delivered (the user's decision); finding that wait is BUG-73.
- Fix: the temporary index is removed in the background, so the branch is made and Start answers at once. Server
  `feature-start-held-index.test.ts` has three tests. Two are regression tests and failed on the old code:
  - "makes the branch and answers while the index's removal is still held" timed out.
  - "is started, not failed, when Windows never lets the index go" got EBUSY "nothing was changed".
  Two more cover the timings for AC1: "logs how long a Start waited behind other card writes" and "logs a step of a
  Start that was slow, such as reading the cards behind a queued scan".
