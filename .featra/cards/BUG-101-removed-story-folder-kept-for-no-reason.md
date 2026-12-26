---
id: BUG-101
type: bug
title: "A removed story's folder is sometimes kept for no reason"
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
created: 2026-12-26T14:00:00Z
history:
  - at: 2026-12-26T14:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

On Windows, when another program holds a file of a merged story's worktree, Featra finishes the removal itself. About 1
time in 120 under load it takes one of git's own files for a new one of the user's, and stops. The folder and the branch
are then left behind, with a message. No work is lost.

## Acceptance criteria

- [ ] Featra's own look at a story's folder changes nothing in the worktree's registration
- [ ] A file that is really new still keeps the folder
- [ ] A regression test with real git fails before the fix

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
