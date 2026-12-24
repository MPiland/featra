---
id: BUG-88
type: bug
title: "Windows E2E: a UAT run's PR stays open after Merge"
status: Done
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
  - at: 2026-12-24T17:10:09Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-24T17:10:09Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

On Windows CI, `uat-run.spec.ts:163` failed once: the feature's PR stayed OPEN instead of MERGED for 30 s. The final
screenshot says "Checks haven't passed on its latest commit yet".

Seen on PR #179 (run 51213405617, head 4b3ae11a, E2E Windows). That PR changes no product code and nothing this spec
imports. The spec passed 25 times in a Windows soak and in the CI run before.

## Acceptance criteria

- [x] The cause is named from evidence, or the card says it couldn't be
- [x] If a `gh` call that ran out of time is the cause, the user can tell that from checks that haven't passed, and the app reads them again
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
  names the `gh` command and why it gave nothing, and the feature whose checks went unread. The 15 s limit is unchanged.
- **Fail-first:** `feature-checks-unread.test.ts` failed 3 of 3 before the fix, each with "Checks haven't passed on its
  latest commit yet." where "Couldn't read its checks. Trying again." was expected. It passes with it.
- **What this doesn't promise:** the spec gives the merge 30 s. If `gh` stalls for its whole 15 s several times in a
  row, the spec can still fail; the screenshot and the log will then name the cause.
- **Filed as BUG-92:** when the GitHub sign-in can't be confirmed, a feature or story can merge locally with its CI failing.
- **Runs, at 52cab5c1:** CI 51226028919 passed on its first attempt; the Windows soak 51226035098 passed `uat-run.spec.ts` 25
  times. The failure was rare before too (25 passes in an earlier soak), so the soak shows no regression, not a cure.
- **Runs, at afaf26de:** CI 51227903684 passed only on its second attempt. The first failed on E2E (Windows) with the
  close hang of BUG-84, not with this bug.
- **Found in review, fixed here:**
  - The first fix took a PR with no checks for one that couldn't be read. Real `gh` says "no checks reported on the
    '<branch>' branch", even when asked for the required ones; the stand-in worded it differently. It now counts as no
    checks yet, which never allows a merge.
  - The log says why, in fixed words such as "gh pr view exited 1", when that changes and not at every read.
  - A PR that can't be read, or comes without its head commit, is also said to be unread, for a feature and for a
    story's Merge. A feature reads again soon, also when only the merge's own read failed.
- **Fail-first, review fixes:** with the stand-in's wording corrected, 15 of the 19 tests in the three files failed.
  All 10 feature tests stopped in their shared setup, on the wording alone. So each other fix was also undone on its
  own, 12 in all, and a test failed each time.
- **Found in the second review, fixed here:**
  - With `checksWhere: local` the checks can have passed on this computer while `gh pr view` fails, yet the user read
    "Couldn't read its checks." When it's the PR that couldn't be read, or came without its head commit, a feature now says
    "Couldn't read its PR. Trying again." and a story's Merge "Couldn't read STORY-1's PR. Try again.", wherever its checks
    run. The checks wording stays for when only the checks couldn't be read.
  - The log also says when a PR that couldn't be read then comes without its head commit.
  - A test proves that two tries that fail for the same reason log one "didn't merge after UAT" line.
- **Fail-first, second review:** 12 of the 21 tests in `feature-checks-unread.test.ts` and `story-merge-unread.test.ts`
  failed, each on the wording. The log's reason and the single line were each proved by undoing them on their own.
- **Found in the last review, fixed here:** after a click on Merge to main or Approve, "Trying again." was untrue, since
  only the merge after UAT is retried. A failed click now ends in "Try again.", for the PR and for the checks. Fail-first:
  all 8 new click tests in `feature-checks-unread.test.ts` failed, each on that wording. A new test in `gh-run.test.ts`
  also covers a `gh pr checks` that runs out of time, which is the likely cause here. It passed at once: that part
  already worked.
- **Runs, at 783ac0ce, with the first review's fixes:** CI 51248841225 passed on its first attempt; the Windows soak 51248999537
  passed `uat-run.spec.ts` 25 times.
- **Run, at 20426e74, with the second review's fixes:** CI 51269121704 failed on E2E (Ubuntu), job 158369379540; the other
  six jobs passed. `work-list.spec.ts:109` found main's copy of a card deleted just after "Apply to owner". That code is the
  same as on main. The likely cause is that git deletes the file before writing it back. Filed as BUG-95.
