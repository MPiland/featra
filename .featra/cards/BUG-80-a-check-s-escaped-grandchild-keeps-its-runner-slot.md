---
id: BUG-80
type: bug
title: A check's escaped grandchild keeps its runner slot
status: In Review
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
---

## Description

A check command's run ends, and frees its runner slot, only when its process's output pipes close. A grandchild that
escapes the killed process tree (a detached or daemonised process that inherited the pipes) keeps them open, so the run
never ends: its slot stays held even after the run limit or a newer run has killed the tree. This was already true
before BUG-78; BUG-78's "its slot is free at once" depends on it.

## Acceptance criteria

- [ ] A run whose process tree was killed, at its limit or because a newer run replaced it, frees its slot even when a
      process that escaped the tree still holds its output pipes.
- [ ] A test with a real command whose grandchild escapes the tree and keeps the pipes open proves it, and fails
      before the fix.

## Notes

- Found in the review of BUG-78 (PR #155).
- Where: `runCommand` (`check-run.ts`) resolves `done` on the child's `close` event, which waits for every holder of
  its stdout and stderr; `check-runner.ts` frees the slot once `done` resolves.
- Found: confirmed with real processes. A check command that starts a grandchild through a launcher that has already
  exited (out of `taskkill /T`'s reach) and in a session of its own (out of the process group's) leaves it holding the
  pipes; after the limit or a stop has killed the tree, `close` never comes and the run, and its slot, wait for it.
  A run nobody killed whose own process exits while such a process holds the pipes also waited, until the limit.
- Fix (ADR 0070, Consequences): `runCommand` ends a run it has killed (its limit, a stop, the app closing) as soon as
  the command's own process exits, or at once if it already had, and lets go of the pipes. The kill is unchanged: the
  tree on Windows, the process group on POSIX, so leftovers are killed as far as the platform lets it reach; one that
  escaped both runs on but holds no slot. A run nobody killed still ends when its pipes close, keeping all its output.
  One change covers card, feature and dev-server runs alike.
- Regression tests: server `check-runner.test.ts`, "a run whose grandchild escaped the kill": at the limit and when
  stopped, the run ends, the grandchild is still alive (it did escape), and card two's check gets the one slot. Before
  the fix both timed out at `await run` ("Test timed out in 30000ms" with a 30 s hang guard).
