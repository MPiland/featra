---
id: BUG-82
type: bug
title: Work watch tests fail when a scan is slow on a busy computer
status: In Review
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-82-work-watch-slow
pr: null
created: 2026-12-17T08:00:00Z
history:
  - at: 2026-12-17T08:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-17T16:00:10Z
    field: status
    from: New
    to: In Review
    by: developer
---

## Description

Two tests in `packages/server/test/work-watch.test.ts` failed in the full unit run during a pre-commit gate on a busy
Windows PC: `expected [ 'Work scan with git took 1944 ms' ] to deeply equal []`. The tests assert that nothing is
logged, but the server logs any work scan that takes 1 s or more. On a busy computer a real scan can take that long, so
the assertion fails for a reason the test isn't about. The file passed alone, and the retried gate passed.

## Acceptance criteria

- [x] The tests check what they are about without depending on how fast the computer is: either the clock is faked, or
      they ignore the slow-scan log line while still failing on any other log line.
- [x] No wait or timeout is raised, and no assertion is removed.
- [x] The tests still fail if the behaviour they guard breaks.

## Tasks

## Notes

- Seen once, on the BUG-81 branch (commit 496c5795's first hook run). Not on the known-flake list.
- Lines asserting `logged` is empty: 84, 102, 124 and 145 at the time of filing.
- Cause: `createWorkWatches` logs each scan through `timed` (BUG-46), which writes `Work scan with git took N ms` for
  a scan of 1 s or more. The watch tests run real git and assert what was logged, so a busy computer's slow scan failed
  them. Four files have the pattern: `work-watch.test.ts`, `-handles`, `-late` and `-settle`.
- Fix: the tests' log drops exactly that line. `slow-log.ts` builds and recognises it (`slowLine`, `isSlowLine`),
  `work-watch.ts` names its scans (`scanName`), and `test/scan-log.ts` (`scanLog`) is the tests' log.
  Every other line still reaches the assertions; none was changed.
- Proof (decisions.md, BUG-82): with `SLOW_MS` at 0, the old tests failed 16 of 23 and the fixed ones passed 18 of 18;
  with a stray log line added too, the fixed ones failed 16 of 18.
