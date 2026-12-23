---
id: BUG-91
type: bug
title: "A temporary checkout can make git forget a worktree whose folder is only away"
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
created: 2026-12-23T04:30:00Z
history:
  - at: 2026-12-23T04:30:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

Before each temporary checkout (a feature's or a bug's checks, or a preview), Featra runs `git worktree prune` in the
user's repository. That covers every worktree, not only Featra's. One whose folder is missing for now, such as on an
unplugged drive, is forgotten: when the folder is back, git no longer takes it as a worktree.

## Acceptance criteria

- [ ] A temporary checkout leaves the registration of every worktree that isn't Featra's own temporary one
- [ ] Featra's own temporary checkouts whose folder is gone are still forgotten
- [ ] A regression test with real git fails before the fix

## Notes

- By reading, not run: `packages/server/src/temp-checkout.ts`, `checkoutAt`, runs `git.move(top, ["worktree", "prune"])`
  first. Its comment says why: worktrees whose folder was removed by hand, or by the OS, are forgotten first.
- Proved with git 2.55 alone, not through Featra: add a worktree, rename its folder, run `git worktree prune`, rename
  the folder back. `git worktree list` no longer has it, and `git status` in it says "not a git repository".
- From git's documentation: a locked worktree is kept.
- Found while fixing BUG-90, whose removal doesn't prune. `worktree-remove.test.ts` ("keeps the registration of a
  worktree whose folder is only away") proves that for a story's removal only.
- The files in such a worktree aren't deleted, but its staged changes and HEAD are kept in the registration, so they go
  with it. By reading.
