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

- [ ] A slow Start is seen again with the step timings in its log, and the log names the wait that made it slow: the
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
