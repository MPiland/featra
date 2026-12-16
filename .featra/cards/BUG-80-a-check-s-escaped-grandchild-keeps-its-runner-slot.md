---
id: BUG-80
type: bug
title: A check's escaped grandchild keeps its runner slot
status: New
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
created: 2026-12-16T16:00:00Z
history:
  - at: 2026-12-16T16:00:00Z
    field: status
    from: null
    to: New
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
