---
id: BUG-125
type: bug
title: The Dev Lead is given the command to remove a missing folder after a story merges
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
created: 2026-12-28T18:00:00Z
history:
  - at: 2026-12-28T18:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-28T22:09:43Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-28T22:09:43Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Medium priority.** A story merges on GitHub into a feature whose own folder is missing, so Featra can't save the story's
card there. You are told to bring the folder back or, if it's gone for good, to run `git worktree remove`. The Dev Lead was
given the same words, though that command is yours to run: it has git forget the folder, with any work staged in it.

To reproduce, with a story that can merge on GitHub:

1. Check out its feature's branch in a folder of its own.
2. Ask the Dev Lead to merge the story, or turn on auto-merge, and delete that folder while the merge runs.
3. The Dev Lead's notice has the command.

## Acceptance criteria

- [x] After a merge the Dev Lead asked for, the Dev Lead is told that the folder is missing and to ask you, without the command
- [x] The same after a story merged on its own
- [x] You still get the command when you merge the story yourself

## Tasks

## Notes

- Found by the review of PR #200. The criteria are proved by `feature-folder-away-merge.test.ts`.
- With auto-merge on and that folder already missing, the story waits in silence: BUG-126.
