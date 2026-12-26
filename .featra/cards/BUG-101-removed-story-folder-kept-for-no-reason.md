---
id: BUG-101
type: bug
title: A removed story's folder is sometimes kept for no reason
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
created: 2026-12-26T14:00:00Z
history:
  - at: 2026-12-26T14:00:00Z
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

On Windows, when another program holds a file of a merged story's worktree, Featra finishes the removal itself. About 1
time in 120 under load it takes one of git's own files for a new one of the user's, and stops. The folder and the branch
are then left behind, with a message. No work is lost.

## Acceptance criteria

- [x] Featra's own look at a story's folder changes nothing in the worktree's registration
- [x] A file that is really new still keeps the folder
- [x] A regression test with real git fails before the fix

## Tasks

## Notes

- Seen as a flaky test: `worktree-remove.test.ts`, "goes when its registration was held too". It failed 4 of 80 with ten
  running at once, and 1 of 120 both on BUG-99's branch and with main's `git-run.ts` and `own-commits.ts`.
- In both failures recorded, the worktree's `index` was dated 2 to 4 ms after the removal began, so `anySince` in
  `worktree-remove.ts` took it for a new file.
- What writes it: `git status` in `uncommitted()` (`merge-git.ts`), run just before the removal's start is noted. It
  rewrote a fresh worktree's index in 40 of 40 runs, and in 0 of 40 with `--no-optional-locks`.
- Likely, not reproduced as the failure itself: the clock behind `Date.now()` and the one behind file times differ a
  little. Files written before `Date.now()` was read were dated up to 1.7 ms after it.
- Likely fix: run that `git status` with `GIT_OPTIONAL_LOCKS=0`, as `foreign-git.ts` does. Don't loosen `anySince`.
- **Fixed** in `uncommitted()`: its `git status` runs with `GIT_OPTIONAL_LOCKS=0`, for all who ask it. `anySince` is
  unchanged. The other read-only `git status`, in `nested-work.ts`, already ran so.
- The tests don't wait for the race. `worktree-look.test.ts` compares the registration before the look and at the removal.
  `worktree-remove.test.ts`, "goes by a clock that is behind too", stops the clock before the look: the old code kept the
  folder and the branch in 3 of 3 runs. That a really new file keeps the folder is in `worktree-remove-kept.test.ts`.
- Load didn't bring the failure back: "goes when its registration was held too" passed 660 of 660 runs on the old code,
  10 or 30 at once, and 660 of 660 on the new. So those runs don't prove the fix.
- Not known: what made the 2 to 4 ms gap. In 4,000 looks of the old code, the index was always written at least 4.1 ms
  before the removal began, more than the 1.7 ms the clocks differ by. The new code wrote it in none of 4,000.
