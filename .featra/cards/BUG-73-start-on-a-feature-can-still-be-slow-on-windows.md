---
id: BUG-73
type: bug
title: Start on a feature can still be slow on Windows
status: In Progress
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-72-73-feature-start
created: 2026-12-14T23:30:00Z
history:
  - at: 2026-12-14T23:30:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-15T16:07:02Z
    field: status
    from: New
    to: In Progress
    by: session:bug-72-73
---

## Description

On Windows, Start on a feature once took more than 5 s to make the feature's branch, with no stall and nothing slow
logged (BUG-67). BUG-67 removed one cause, the wait for a temporary index file to be removed. Two other waits that fit
the evidence are now timed in the log, and this card waits for a slow Start to show which one it was.

## Acceptance criteria

- [x] A slow Start is seen again with the step timings in its log, and the log names the wait that made it slow: the
      wait behind other card writes, a queued scan in "reading the cards", or another step.
- [ ] That wait is fixed, and a regression test that reproduces it fails before the fix. The fix doesn't raise a wait.

## Notes

- Follows BUG-67 (`.featra/cards/BUG-67-design-review-e2e-feature-branch-not-created-in-time-on-windows.md`; first
  seen in run 49068928689, `design-review.spec.ts:61`). The evidence and the three waits are in decisions.md under
  BUG-67.
- The log lines to look for, logged at `SLOW_MS` (1 s) or more: `Start <id>: waited N ms for other card writes`, and
  `Start <id>: <step> took N ms` for "reading the cards", "reading git", "making its commit", "creating its branch"
  and "reading the cards again". Queued scans show up in the two card-reading steps.
- A 165-test Windows soak (runs 49328348218 and 49340175294) didn't reproduce a slow Start.
- 2026-12-15 (session bug-72-73): still no slow Start with the step timings. Every Windows E2E run since BUG-67 merged passed, and the app logs are uploaded only when a job fails. The one slow Start in a saved log (1,315 ms, run 49417031032) ran code from before the timings. A code read found no untimed wait before the branch (decisions.md).
- 2026-12-17 (BUG-81, `.featra/cards/BUG-81-send-annotations-start-feature-branch-late-on-windows.md`): the slow Start
  is seen, with the step timings. Run 49971151895, E2E (Windows), `send-annotations.spec.ts:44`, through
  `browser-journey.ts:18`. Its `main.log` has `The server was blocked for 630 ms` (03:59:46.981),
  `draft.approve answer took 2459 ms` (03:59:49.787) and `Start FEAT-2: reading git took 2818 ms` (03:59:52.610); the
  next test's log has `The server was blocked for 1458 ms`. The time is in "reading git" (four git reads, about 700 ms
  each), not the lane wait: Start waited about 0.4 s behind Approve, under `SLOW_MS`, so it wasn't logged.
- BUG-81 cut Start's waits on git before the branch from twelve to seven (git commands that don't need each other's
  answers run together). Left open here: at that run's pace, seven waits is still about 5 s, so a starved Windows runner
  can still miss the 5 s poll in `browser-journey.ts:18` and the other journeys that wait for the branch.
