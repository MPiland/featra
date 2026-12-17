---
id: BUG-82
type: bug
title: Work watch tests fail when a scan is slow on a busy computer
status: New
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
created: 2026-12-17T08:00:00Z
history:
  - at: 2026-12-17T08:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

Two tests in `packages/server/test/work-watch.test.ts` failed in the full unit run during a pre-commit gate on a busy
Windows PC: `expected [ 'Work scan with git took 1944 ms' ] to deeply equal []`. The tests assert that nothing is
logged, but the server logs any work scan that takes 1 s or more. On a busy computer a real scan can take that long, so
the assertion fails for a reason the test isn't about. The file passed alone, and the retried gate passed.

## Acceptance criteria

- [ ] The tests check what they are about without depending on how fast the computer is: either the clock is faked, or
      they ignore the slow-scan log line while still failing on any other log line.
- [ ] No wait or timeout is raised, and no assertion is removed.
- [ ] The tests still fail if the behaviour they guard breaks.

## Tasks

## Notes

- Seen once, on the BUG-81 branch (commit 496c5795's first hook run). Not on the known-flake list.
- Lines asserting `logged` is empty: 84, 102, 124 and 145 at the time of filing.
