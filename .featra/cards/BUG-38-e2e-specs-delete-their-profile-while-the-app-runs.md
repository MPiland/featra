---
id: BUG-38
type: bug
title: E2E specs delete their profile while the app runs
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-38-profile-delete
pr: "177"
created: 2026-11-22T00:00:00Z
history:
  - at: 2026-11-22T00:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-22T23:29:09Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-22T23:29:09Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

When an e2e spec fails, its `finally` deletes the test profile while the app is still running. On Windows this hides
the real error behind a 60 s timeout, and it deletes the app's log, so the run keeps no `electron-N-logs`.

Seen in STORY-68's accept run (44843791866). `settings.spec.ts:84` failed in 7 ms on an ENOENT read. CI reported a 60 s
timeout instead, and there was no app log to read. Only the Playwright trace showed the real cause, which was fixed in
PR #80. The known "settings.spec 60 s" flake may have been this same pattern.

## Acceptance criteria

- [x] A failing e2e spec reports its first error, not a later teardown timeout.
- [x] The app's log of a failed spec is kept in the CI artifacts.
- [x] The profile is removed only after the app has closed, or is left for CI to clean up.

## Tasks

- [x] Find every spec that deletes its profile in `finally` while the app may still run
- [x] Close the app before removing the profile, in one shared helper
- [x] Add a regression check that a failed spec keeps its log

## Notes

- Found by the STORY-68 developer while fixing the settings.spec race (PR #80, 2026-11-21).
- Cause (developer, 2026-12-22): specs close their app at the end of `try` and remove the profile in `finally`, so
  after a failed step `finally` ran with the app still open. On Windows `rm` retried on the app's files until the test
  timed out, and the step's error never left `finally`. On every OS the log went with the profile before the evidence
  fixture copied it. Run 44843791866 kept `electron-54-window-1.png` and `electron-54.zip`, but no `electron-54-logs`.
- Fix: `apps/desktop/e2e/temp-dirs.ts` makes every temporary folder. While an app the test launched is open, its
  `dispose` leaves the folder for the evidence fixture, which removes it after closing the apps and keeping their logs.
  The spec-local `rm` disposers use it too, so every spec is covered without changing any spec.
- Proof: `apps/desktop/test/e2e-temp-dirs.test.ts` fails against the old `dispose` (EBUSY replaces the step's ENOENT;
  no `electron-<n>-logs/main.log`). The e2e check `evidence-run.spec.ts` was pushed before the fix. Pre-fix soak:
  Windows 51113770456 timed out at 15 s with no log; Ubuntu 51113778071 kept no log. Post-fix soaks of evidence-run,
  failure-evidence and settings, 5 runs each, on aaef647b before main was merged, all passed: Windows 51121314492,
  Ubuntu 51121322992, macOS 51121328409. PR CI after the merge of main (f8a2709d): 51126975733, green on all three OSes.
- AC2 is proved where CI looks: `evidence-run.spec.ts` checks for `electron-<n>-logs/main.log` in the nested test's
  output folder. That folder is inside `apps/desktop/test-results`, which CI uploads when a test fails.
- Every spec, for task 1: they all make their profiles, projects and stand-ins with `tempUserData`, `tempProject` or
  `tempDir`, or route their own disposers through `removeWhenAppsClosed`. In review round 2,
  `review-feature.spec.ts`'s story worktree was routed too. Out of scope: `uat-journey.ts`'s `commitOnBranch` and
  `bug-checks.spec.ts`'s `commitOnBranch` remove a worktree in the middle of a test, right after
  `git worktree remove` has deleted it. The app never opens that folder. `rerun-feature-checks.spec.ts` deletes only
  a one-file hold marker.
- Review round 2: when teardown fails more than once, one error now lists each failure in its message. This also
  covers `closeLeftRunning`. Faked-clock unit cases cover a hung app whose folders are still removed, and two failures
  at once. Each failed against a broken variant first.
