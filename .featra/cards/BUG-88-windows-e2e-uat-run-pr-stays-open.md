---
id: BUG-88
type: bug
title: "Windows E2E: a UAT run's PR stays open after Merge"
status: New
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-88-uat-merge-stays-open
pr: "180"
created: 2026-12-23T03:00:00Z
history:
  - at: 2026-12-23T03:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

On Windows CI, `uat-run.spec.ts:163` failed once: the feature's PR stayed OPEN instead of MERGED for 30 s. The final
screenshot says "Checks haven't passed on its latest commit yet".

Seen on PR #179 (run 51213405617, head 4b3ae11a, E2E Windows). That PR changes no product code and nothing this spec
imports. The spec passed 25 times in a Windows soak and in the CI run before.

## Acceptance criteria

- [x] The cause is named from evidence, or the card says it couldn't be
- [x] If a `gh` call that ran out of time is the cause, the user can tell that from checks that haven't passed, and the
      app reads them again
- [x] A regression test fails before the fix

## Tasks

- [x] Break down when picked up

## Notes

- Lead from BUG-87's developer, not proved: the first CI read after a focus event took 15.0 s, exactly the app's limit
  for a `gh` call (`GH_TIMEOUT_MS`). The app may have given up on a stalled stand-in `gh`, as in BUG-28, and logged
  nothing about it. A real slow `gh` would then look the same to a user.
- **Cause, as far as the evidence goes:** the app couldn't read GitHub, and said the checks hadn't passed. In the failed
  run (job 158185399185), the read before the stand-in's checks were set to passed took 15.0 s and said "Checks
  failed.". The next one, about 15 s after the focus event that asked for it, said "Checks haven't passed on its latest
  commit yet". The PR's head was the branch's tip, and the stand-in had passed checks by then, so only a `gh pr view` or
  `gh pr checks` that gave no answer leads the code to that message.
- **Not proved:** that the call ran out of time rather than failed at once, which of the two it was, and why the
  stand-in `gh` stalled on that runner. Two reads of about 15 s fit `GH_TIMEOUT_MS`, but the app logged nothing.
- **Product fault, proved by test:** checks that couldn't be read were told as checks that hadn't passed, nothing was
  logged, and they were read again only at the next PR interval (2 minutes by default) or when the window got focus. A
  merge whose checks had passed could wait that long. A story's Merge gave the same wrong reason.
- **Fix:** a feature says "Couldn't read its checks. Trying again." and reads them again after 15 s, then 30 s, 60 s and
  so on, never later than the PR interval. A story's Merge says "Couldn't read STORY-1's checks. Try again." The log
  names the `gh` command that ran out of time or couldn't run, and the feature whose checks went unread. The 15 s limit
  is unchanged.
- **Fail-first:** `feature-checks-unread.test.ts` failed 3 of 3 before the fix, each with "Checks haven't passed on its
  latest commit yet." where "Couldn't read its checks. Trying again." was expected. It passes with it.
- **What this doesn't promise:** the spec gives the merge 30 s. If `gh` stalls for its whole 15 s several times in a
  row, the spec can still fail; the screenshot and the log will then name the cause.
- **Seen, not changed:** a `gh auth status` that runs out of time makes the app treat GitHub as not set up for a minute.
- **Runs, at 52cab5c1:** CI 51226028919 passed on its first attempt; the Windows soak 51226035098 passed `uat-run.spec.ts` 25
  times. The failure was rare before too (25 passes in an earlier soak), so the soak shows no regression, not a cure.
