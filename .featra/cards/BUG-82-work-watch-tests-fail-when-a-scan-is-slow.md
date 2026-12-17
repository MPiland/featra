---
id: BUG-82
type: bug
title: Work watch tests fail when a scan is slow on a busy computer
status: Done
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
  - at: 2026-12-17T17:14:27Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-17T17:14:27Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

Two tests in `packages/server/test/work-watch.test.ts` failed in the full unit run during a pre-commit gate on a busy
Windows PC: `expected [ 'Work scan with git took 1944 ms' ] to deeply equal []`. The tests assert that nothing is
logged, but the server logs any work scan that takes 1 s or more. On a busy computer a real scan can take that long, so
the assertion fails for a reason the test isn't about. The file passed alone, and the retried gate passed.

## Acceptance criteria

- [x] The tests check what they are about without depending on how fast the computer is: either the clock is faked, or they ignore the slow-scan log line while still failing on any other log line.
- [x] No wait or timeout is raised, and no assertion is removed.
- [x] The tests still fail if the behaviour they guard breaks.

## Tasks

## Notes

- Seen once, on the BUG-81 branch (commit 496c5795's first hook run). Not on the known-flake list.
- Lines asserting `logged` is empty: 84, 102, 124 and 145 at the time of filing.
- Cause: `timed` (BUG-46) logs `<what> took N ms` for a work scan or a page answer of 1 s or more. Tests that run real
  git or a real server and assert what was logged failed when a busy computer made one slow.
- Scope, found by running the whole server suite with `SLOW_MS` at 0: twelve files. `work-watch.test.ts`, `-handles`,
  `-late`, `-settle`, `services-git.test.ts`, `ws-work.test.ts`, `ws-server.test.ts`, `ws-roles.test.ts`,
  `ws-chat.test.ts`, `ws-chat-list.test.ts`, `ws-chat-restore.test.ts` and `ws-chat-working.test.ts`. Tests that fake
  the clock already (settle steps at 0 ms) don't depend on speed and are unchanged.
- Fix: those tests' log is `untimedLog(logged)` (`test/untimed-log.ts`). It drops exactly `slowLine(name, ms)` for a
  scan name (`scanName`, work-watch.ts) or an answer name (`answerName`, ws-server.ts, over `SERVER_METHODS`) and keeps
  every other line. No assertion changed.
- Proof (decisions.md, BUG-82): with `SLOW_MS` at 0, main's twelve files failed 28 tests and the fixed ones passed 51 of
  51 (with the helper's test); with a stray log line after each scan and answer too, the fixed ones failed the same 28.
