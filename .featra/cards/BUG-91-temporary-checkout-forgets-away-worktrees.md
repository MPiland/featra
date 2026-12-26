---
id: BUG-91
type: bug
title: A temporary checkout can make git forget a worktree whose folder is only away
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-91-worktree-registrations
pr: "186"
created: 2026-12-23T04:30:00Z
history:
  - at: 2026-12-23T04:30:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-26T18:06:08Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-26T18:06:08Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

Before each temporary checkout (a feature's or a bug's checks, or a preview), Featra runs `git worktree prune` in the
user's repository. That covers every worktree, not only Featra's. One whose folder is missing for now, such as on an
unplugged drive, is forgotten: when the folder is back, git no longer takes it as a worktree.

## Acceptance criteria

- [x] A temporary checkout leaves the registration of every worktree that isn't Featra's own temporary one
- [x] Featra's own temporary checkouts whose folder is gone are still forgotten
- [x] A regression test with real git fails before the fix

## Tasks

## Notes

- By reading, not run: `packages/server/src/temp-checkout.ts`, `checkoutAt`, runs `git.move(top, ["worktree", "prune"])`
  first. Its comment says why: worktrees whose folder was removed by hand, or by the OS, are forgotten first.
- Proved with git 2.55 alone, not through Featra: add a worktree, rename its folder, run `git worktree prune`, rename
  the folder back. `git worktree list` no longer has it, and `git status` in it says "not a git repository".
- From git's documentation: a locked worktree is kept.
- Found while fixing BUG-90, whose removal doesn't prune. `worktree-remove.test.ts` ("keeps the registration of a
  worktree whose folder is only away") proves that for a story's removal only.
- The files in such a worktree aren't deleted, but its staged changes and HEAD are kept in the registration, so they go
  with it. By reading; the regression test now shows it for the staged changes.
- **Fixed** in `temp-checkout.ts`: before each temporary checkout, only worktrees named as Featra's own temporary ones are
  looked at, and each whose folder is gone is removed by itself (`git worktree remove`), with its owner file.
- No other prune of a whole repository in the product or its tooling. One is in the E2E helper `side-worktree.ts`, which
  runs only in a test's own temporary repository.
- Not covered: git's own housekeeping (`git gc`) forgets a worktree whose folder has been away for three months. Featra
  turns that off for the gits it runs; the user's own git still does it, unless the worktree is locked.
- Not covered: a user's own worktree named like Featra's temporary ones (`featra-bug-checks-…`) is still forgotten while
  its folder is away. They are known by name only.
- **Side effect:** the old prune also cleared worktrees whose folder the user had deleted by hand. Git now keeps their
  branch taken until the user runs `git worktree remove`. Refusing is right, as git can't tell such a folder from one that
  is only away, but the messages don't say what to do: BUG-102.
