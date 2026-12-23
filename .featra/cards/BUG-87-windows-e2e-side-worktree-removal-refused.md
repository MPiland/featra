---
id: BUG-87
type: bug
title: "Windows E2E: removing a test's side worktree is refused"
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-87-side-worktree-locked
pr: "179"
created: 2026-12-22T23:30:00Z
history:
  - at: 2026-12-22T23:30:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-23T03:03:32Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-23T03:03:32Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

On Windows, an e2e test's own `git worktree remove --force` can fail with "failed to delete …-side: Permission denied"
while another process still uses that folder. The test then fails although the app did nothing wrong.

Seen on PR #178 (run 51191241473, head 64825dcc, E2E Windows): `uat-failure.spec.ts:27`, in `commitOnBranch`
(`uat-journey.ts`). Nothing in that PR touches e2e.

## Acceptance criteria

- [x] What held the folder is named from evidence, or the card says it couldn't be
- [x] A test's side worktree is removed even when a process holds the folder briefly, in one shared helper that every spec uses
- [x] A removal that stays refused still fails the test, with git's reason

## Tasks

- [x] Find what held the folder in run 51191241473
- [x] One shared helper, and every spec's removal through it
- [x] Unit test with real git and a real holder, failing on the old direct call
- [x] Windows soak of the specs that remove a side worktree

## Notes

- BUG-66 hit the same line of the same spec with another failure: a 60 s timeout. Since its fix the app commits UAT
  writes in whichever checkout has the feature's branch, so the app's own git may be running in the side worktree while
  the test removes it. Checked below.
- **The holder in run 51191241473 couldn't be named.** Nothing in its artifacts lists processes. What is known:
  - The app was writing FEAT-2's card in that worktree during the removal. Its log has "UAT can't start the Tester on
    FEAT-2: ENOENT … .featra-tmp" at 23:02:49.739Z. That write comes before the app's `git commit`, and nothing runs
    git after it fails, so the app's commit wasn't the holder in this run.
  - Local probes on Windows 11 with git 2.55: open Node handles, the app's file watches and git's housekeeping never
    caused a refusal. A card written during the removal can (10 of 780), but git then says "Directory not empty".
  - Any process whose working folder is the worktree gives CI's exact message. What is left as the holder is a
    short-lived process, or a program outside the test such as a virus scanner. Neither is shown.
- **The app's own commit can cause the same failure in other runs.** A `git commit` in the worktree, made as the app
  makes it, gave "Permission denied" and left an empty folder in 3 of 360 removals. The app needs that commit
  (BUG-66) and it takes about 0.2 s, so this isn't a handle kept too long.
- **The app's own worktree removal has the same bug**, found in review: it runs git's removal again after a refusal,
  which can't work. Filed as BUG-90, not fixed here.
- After any refusal git has already dropped the worktree's registration, so a second `git worktree remove` fails with
  "is not a working tree". The helper (`apps/desktop/e2e/side-worktree.ts`) removes what git left instead, in a fixed
  number of tries (one at once, then 20 more 100 ms apart; not a deadline), and writes a line to the run's output each
  time it was needed.
- Review fixes: with the folder and its registration both held, git empties both and leaves both, which the helper took
  for a removal refused before anything was deleted, so it never tried again. It now asks git whether the folder is
  still a worktree. In teardown, a removal that stays refused is reported by the fixture, so it no longer replaces the
  step's error or skips the spec's other removals. Both tests failed first, with git's "failed to delete".
- `review-feature.spec.ts` removes its Dev Lead's worktree without `--force`. Nothing said it was on purpose; it is
  kept, because git then refuses if an uncommitted edit would be lost.
- Fail-first, `apps/desktop/test/e2e-side-worktree.test.ts` on Windows with the old direct call: 3 failed, 2 passed,
  with "error: failed to delete '…/side': Permission denied". With the helper: 5 passed.
- Windows soak at 15ee68ab, run 51206543039: `uat-failure`, `uat-run`, `feature-progress` and `review-feature`, 25 times
  each, 100 passed. Git was never refused in it, so it shows the specs work with the helper; the rescue itself is
  proved by the unit test's real holder.
- CI run 51206546261 at 15ee68ab: E2E passed on Windows, macOS and Ubuntu. The Gate failed on the new unit test's own
  cleanup: it released its hold twice, and git had by then removed the empty `.git/worktrees`. Each hold is now
  released once. A replay with real git on Linux confirmed that the hold holds there and that the removal then succeeds.
- CI run 51213405617 at 4b3ae11a: the Gate, packages, and Ubuntu and macOS E2E passed. E2E Windows had 126 passed and 1
  failed, `uat-run.spec.ts:163`, whose PR stayed open. That is BUG-88; the spec used nothing this branch had changed by then.
