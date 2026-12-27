---
id: BUG-108
type: bug
title: "Reading the project fails for a moment while a worktree is being made or removed"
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
created: 2026-12-26T23:01:55Z
history:
  - at: 2026-12-26T23:01:55Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

While a git makes or removes a worktree, its registration under `.git/worktrees` is only half there. `git worktree list`
then fails as a whole, and so does the scan of the project that asked. What the user just did is refused with git's own
words, though nothing is wrong and the same action works a moment later. Featra does this to itself when a feature's
checks make or remove their temporary checkout.

## Acceptance criteria

- [ ] An action that reads the project while a worktree's registration is half there works once it is whole, or gone
- [ ] A registration that stays half there, as after a crash, is still reported, not waited for without end

## Notes

- Seen in `bug-done.test.ts`, "has its knowledge dropped by Dismiss in the Inbox", with many test files at once: twice on
  2026-12-26, in the branch of PR #190 with main merged in. Alone the file passes. Filing the bug was refused with
  "git worktree failed: fatal: failed to read .git/worktrees/featra-feature-checks-1FyKaI/commondir: No such file or
  directory".
- Not reproduced on its own yet: the reviewer of PR #190 tried once, by deleting `commondir` from a finished
  registration, and `git worktree list` didn't fail.
- The scan's list is `worktrees()` in `repo-git.ts`. `git-checkout.ts`, `temp-checkout.ts` and `worktree-remove.ts` ask
  git for the same list.
- `runPatiently` (`git-run.ts`) waits for a lock another git holds, but doesn't know this failure.
- `fileBug` in `test/bug-branch.ts` now says why a bug wasn't filed; before, the test failed on a missing `id`.
