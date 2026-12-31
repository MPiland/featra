---
id: BUG-144
type: bug
title: The message for a missing folder doesn't say to unlock it first
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: null
pr: null
created: 2026-12-30T12:00:00Z
history:
  - at: 2026-12-30T12:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-31T20:55:12Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-31T20:55:12Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** When a story's or feature's folder is missing, Featra gives the user `git worktree remove` to have git forget it. If the
folder was locked, git refuses that until it's unlocked, and the message doesn't say so.

## Acceptance criteria

- [x] For a locked folder, the message says to unlock it first, with a step that works
- [x] For a folder that isn't locked, the message stays as it is
- [x] A regression test fails before the fix

## Tasks

## Notes

- **Where:** `folder-missing.ts` in the server. Texts for the Dev Lead ask the user and never give the command.
- Split from BUG-136 on 2026-12-30.
