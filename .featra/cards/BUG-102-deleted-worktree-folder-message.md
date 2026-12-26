---
id: BUG-102
type: bug
title: "A branch held by a deleted worktree folder gets a message that doesn't say what to do"
status: New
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
---

## Description

**Low priority.** When the user deletes a worktree's folder by hand, git keeps the worktree on its list and its branch
taken. Featra then refuses to move that branch, but its message only says that the folder is gone, or that the branch is
open in another folder. Neither says how to get on.

## Acceptance criteria

- [ ] When the folder that has a branch isn't there, Merge says which folder is missing and what to do: bring it back, or
      remove the worktree
- [ ] Starting a story on such a branch says the same, not that it is open in another folder
- [ ] A worktree whose folder is only away is never forgotten by Featra on its own
- [ ] A regression test with real git fails before the fix

## Notes

- Found in the review of BUG-91. The repository-wide prune it took out used to clear these by accident, at the next check
  or preview.
- Reproduced: delete the folder of a worktree that has a feature's branch, then `git.publish` on that branch throws "…
  is gone." `git worktree add` for the branch says "missing but already registered worktree".
- By reading only: starting a story says its branch "is open in another folder" (`SPAWN_MESSAGES.inUse`,
  `story-spawn.ts`). A full Merge or start wasn't run.
- The remedy is `git worktree remove <folder>`, which drops only that worktree.
