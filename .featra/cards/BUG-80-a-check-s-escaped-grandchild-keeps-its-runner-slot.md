---
id: BUG-80
type: bug
title: A check's escaped grandchild keeps its runner slot
status: Done
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-80-grandchild-slot
pr: null
created: 2026-12-16T16:00:00Z
history:
  - at: 2026-12-16T16:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-17T01:00:00Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-17T01:30:00Z
    field: status
    from: In Progress
    to: In Review
    by: dev-lead
  - at: 2026-12-17T04:33:20Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-17T04:33:20Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

A check command's run ends, and frees its runner slot, only when its process's output pipes close. A grandchild that
escapes the killed process tree (a detached or daemonised process that inherited the pipes) keeps them open, so the run
never ends: its slot stays held even after the run limit or a newer run has killed the tree. This was already true
before BUG-78; BUG-78's "its slot is free at once" depends on it.

## Acceptance criteria

- [x] A run whose process tree was killed, at its limit or because a newer run replaced it, frees its slot even when a process that escaped the tree still holds its output pipes.
- [x] A test with a real command whose grandchild escapes the tree and keeps the pipes open proves it, and fails before the fix.

## Tasks

## Notes

- Found in the review of BUG-78 (PR #155).
- Where: `runCommand` (`check-run.ts`) resolves `done` on the child's `close` event, which waits for every holder of
  its stdout and stderr; `check-runner.ts` frees the slot once `done` resolves.
- Found: confirmed with real processes. A check command that starts a grandchild through a launcher that has already
  exited (out of `taskkill /T`'s reach) and in a session of its own (out of the process group's) leaves it holding the
  pipes; after the limit or a stop has killed the tree, `close` never comes and the run, and its slot, wait for it.
  A run nobody killed whose own process exits while such a process holds the pipes also waited, until the limit.
- Fix (ADR 0070, Consequences): `runCommand` ends a run it has killed (its limit, a stop, the app closing) once the
  command's own process has exited and its pipes have closed, or `CLOSE_GRACE_MS` (300 ms) after that exit if they
  don't, and then lets go of the pipes. The kill is unchanged. On POSIX it kills the process group, so orphans still in
  it die even after the command's own process has exited. On Windows `taskkill /T` reaches only the tree still hanging
  from a live process: a process whose parent had already exited survives, and once the command's own process has
  exited nothing is killed, as its id may be reused. A survivor runs on but holds no slot. A run nobody killed still
  ends when its pipes close, keeping all its output. One change covers card, feature, preview and dev-server runs.
- Review of PR #157: a killed run's `done` now means only its own process is gone, not its whole tree (ADR 0070);
  `stop` does nothing once the run has ended; the escaped-grandchild test starts the grandchild outside the card's
  folder and arms its cleanup before it waits, so no `featra-runner-*` folder is left behind.
- Regression tests: server `check-runner.test.ts`, "a run whose grandchild escaped the kill": at the limit and when
  stopped, the run ends, the grandchild is still alive (it did escape), and card two's check gets the one slot. Before
  the fix both timed out at `await run` ("Test timed out in 30000ms" with a 30 s hang guard). Review: "keeps the last
  line printed after the kill": the grandchild prints as soon as the check's process is gone and lets go of the pipes;
  ending on `exit` with no grace lost it ("expected '' to contain 'last words'").
