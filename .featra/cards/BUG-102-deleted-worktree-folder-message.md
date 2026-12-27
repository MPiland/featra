---
id: BUG-102
type: bug
title: A branch held by a deleted worktree folder gets a message that doesn't say what to do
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
created: 2026-12-26T20:00:00Z
history:
  - at: 2026-12-26T20:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-27T02:34:11Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-27T02:34:11Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** When the user deletes a worktree's folder by hand, git keeps the worktree on its list and its branch
taken. Featra then refuses to move that branch, but its message only says that the folder is gone, or that the branch is
open in another folder. Neither says how to get on.

## Acceptance criteria

- [x] When the folder that has a branch isn't there, Merge says which folder is missing and what to do: bring it back, or remove the worktree
- [x] Starting a story on such a branch says the same, not that it is open in another folder
- [x] A worktree whose folder is only away is never forgotten by Featra on its own
- [x] A regression test with real git fails before the fix

## Tasks

## Notes

- Found in the review of BUG-91. The repository-wide prune it took out used to clear these by accident, at the next check
  or preview.
- Reproduced: delete the folder of a worktree that has a feature's branch, then `git.publish` on that branch throws "…
  is gone." `git worktree add` for the branch says "missing but already registered worktree".
- By reading only: starting a story says its branch "is open in another folder" (`SPAWN_MESSAGES.inUse`,
  `story-spawn.ts`). A full Merge or start wasn't run.
- The remedy is `git worktree remove <folder>`, which drops only that worktree.
- Fixed with BUG-95. One message names the folder and says what to do (`folder-missing.ts`): for Merge, starting a story,
  Accept, saving a card, ending a feature and the Inbox's knowledge. Accept and saving a card said only "is gone" too.
- Proved on real git by `folder-missing.test.ts`, `feature-folder-missing.test.ts`, `story-spawn-edge.test.ts` and
  `knowledge-inbox.test.ts`; ADR 0034 amended.
- After the review of PR #190:
  - Abandon and Hold name the folder too.
  - The message says that the command is for a folder that is gone for good: it also drops what is staged or unfinished in
    that worktree.
  - A folder that only can't be read no longer counts as missing.
  - With auto-merge on, the Dev Lead is told once when the story's own folder is missing, or its feature's.
  - A story merged on GitHub while its feature's folder is missing waits in the Inbox, which says why
    (`folder-missing-beside.test.ts`). Before, that was only in the log.
- Gap: a card whose own folder is missing still leaves the Work list, so the message is seen only from a view that was
  already open, or from a session. If it was merged on GitHub, nothing is said until the folder is back.
- Two small things found on the way are BUG-107.
