---
id: BUG-108
type: bug
title: Reading the project fails for a moment while a worktree is being made or removed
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
created: 2026-12-26T23:01:55Z
history:
  - at: 2026-12-26T23:01:55Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-27T15:26:16Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-27T15:26:16Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

While a git makes or removes a worktree, its registration under `.git/worktrees` is only half there. `git worktree list`
then fails as a whole, and so does the scan of the project that asked. What the user just did is refused with git's own
words, though nothing is wrong and the same action works a moment later. Featra does this to itself when a feature's
checks make or remove their temporary checkout.

## Acceptance criteria

- [x] An action that reads the project while a worktree's registration is half there works once it is whole, or gone
- [x] A registration that stays half there, as after a crash, is still reported, not waited for without end

## Tasks

## Notes

- Seen in `bug-done.test.ts`, "has its knowledge dropped by Dismiss in the Inbox", with many test files at once: twice on
  2026-12-26, in the branch of PR #190 with main merged in. Alone the file passes. Filing the bug was refused with
  "git worktree failed: fatal: failed to read .git/worktrees/featra-feature-checks-1FyKaI/commondir: No such file or
  directory".
- The reviewer of PR #190 tried once to reproduce it, by deleting `commondir` from a finished registration, and `git
  worktree list` didn't fail.
- Reproduced with git 2.55 on Windows. An empty `commondir` makes the list fail every time: git makes that file and then
  writes it. A `locked` that goes away while the list reads it does so too. Of 7,686 lists run while other gits made and
  removed worktrees, 15 failed: 12 on `locked` and 3 on `commondir`, in the words above.
- The same failure also stops `worktree add`, `worktree remove`, `branch -D`, `checkout -B` and `fetch`.
- The scan's list is `worktrees()` in `repo-git.ts`. `git-checkout.ts`, `temp-checkout.ts` and `worktree-remove.ts` ask
  git for the same list.
- `runPatiently` (`git-run.ts`) waits for a lock another git holds, but doesn't know this failure.
- `fileBug` in `test/bug-branch.ts` now says why a bug wasn't filed; before, the test failed on a missing `id`.
- Fixed: `runPatiently` also waits while git names one of those two files (`halfRegistered`), and every list of worktrees
  goes through it. It gives up after the same 20 waits, about 2 seconds, and says git's own words
  (`half-registered.test.ts`; ADR 0071 amended).
- The same race run again with the fix: of 7,718 lists none failed, and git was run again 26 times.
- Starting a story failed all the same, found in the review of PR #192: `git worktree add -b` makes the branch, then fails
  on the half registration, and its second run says the branch exists. The branch is now made first, on its own
  (`story-start-half-registered.test.ts`). No other command Featra runs changes something before it reads the
  registrations.
- That also mends taking back a failed start: it could delete a branch another program made in the same moment.
- Git puts words between the file and the system's reason in some languages (Turkish, Italian, Korean, Japanese,
  Bulgarian; traditional Chinese for `locked`). Those count too.
- What a registration that stays broken does to Start and Merge is BUG-111.
