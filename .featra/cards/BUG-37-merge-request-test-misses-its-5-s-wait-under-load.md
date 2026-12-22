---
id: BUG-37
type: bug
title: Merge request test misses its 5 s wait under load
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-37-merge-request-wait
pr: "174"
created: 2026-11-19T21:45:00Z
history:
  - at: 2026-11-19T21:45:00Z
    field: status
    from: null
    to: New
    by: session:story-66
  - at: 2026-12-22T04:51:08Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-22T04:51:08Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

`packages/server/test/merge-request.test.ts` "request_merge (AC3) > puts an approval card in front of the user in the
Dev Lead's chat, and approving merges" failed in 2 of 2 full local `pnpm check` runs during STORY-66 on Windows
(2026-11-19). Each run took about 13 minutes. Both failed the same way:

```
AssertionError: expected [] to deeply equal [ Array(1) ]   (no "merged" notice for lead-1)
 ❯ test/merge-request.test.ts:36:30
     36|     expect(await notices(1)).toEqual([
Error: Hook timed out in 120000ms.
 ❯ prWorld test/story-prs-world.ts:163:3   (afterEach)
```

The test passes alone (both server files, 28 tests, 35 s), and the pre-commit gate passed in the same worktree right
after. STORY-66 doesn't change the merge, request or chat code this test uses.

Likely cause: the test's `notices(n)` helper polls for a fixed 5 s (200 × 25 ms). The local merge it waits on runs
real git (verify, merge, branch delete), and under full-suite load that can take longer. The `afterEach` then hangs for
120 s, maybe because closing waits on the merge that is still running. If so, it's the test's wait, not a product bug.
The cause looks like BUG-35's (a fixed wait missed under load), but this is a different module and wait, so it's filed
separately.

## Acceptance criteria

- [x] The cause is found and recorded in Notes. If it is a product bug, a regression test fails before the fix.
- [ ] The test passes 50 full `pnpm test:unit` runs in a row on Windows, with its assertions unchanged.
- [x] A slow merge doesn't make `afterEach` hang for 120 s. - The 120 s teardown hang was never reproduced: the fix removes the race believed to cause it, and `merge-request-teardown.test.ts` proves teardown now waits for a merge still running.

## Tasks

- [x] Time how long the local merge takes to send its notice under load
- [x] Fix the cause without weakening the test (for example, wait on the merge's notice rather than a fixed 5 s)
- [x] Find out why `afterEach` hangs while a merge is running

## Notes

- Found by STORY-66 (PR #78). The gate log for one failure is in the STORY-66 session's scratchpad (vitest-all.txt).
  The other failure in those runs was BUG-35's send back test, and the third was the BUG-6 hook test, which fails only
  because PowerShell has no `sh` on PATH.
- **Cause (2026-12-21):** the test's wait, not a product bug. `request_merge` answers once the user is asked; the
  merge runs after it, and its notice comes when the merge's last step is done. `notices(n)` gave up after 200 polls of
  25 ms (about 5 s) and returned what it had. The merge runs about ten real git commands plus scans, and under a
  loaded gate git starts stall (BUG-28), so the merge outlasted the poll. A probe adding 1 s to each of the merge's git
  calls failed the same way after 6.3 s, with 7 git calls run and no notice yet.
- **Teardown:** the failed test left the merge running, and teardown (closing the scanner, which waits for scans in
  flight, then removing the repository) raced its git and scans. The probe's teardown took about 2.6 s; the 120 s of
  STORY-66's loaded gates wasn't reproduced. The fix removes the race: teardown now waits for the merge to end.
- **CI:** the failed-job logs of the last 132 failed CI runs never show this test failing (its file passes in 1.3 to
  2.5 s there). It failed only in local full gates under load.
- **Fix:** the merge world's `noticed(n)` answers when the `n`th notice is told, however long that takes, and is named
  at the hang guard if it never is. The world counts the merges allowed through `request_merge`, and each test's
  teardown waits for them (`merging()`) before the repository goes. The "chat ends" test's 5 s retry loop now uses
  `until`. Assertions unchanged; no product change, so no CHANGELOG line or ADR.
- **Fail-first:** `packages/server/test/merge-request-slow.test.ts` holds the merge's git back. With the old poll and
  a minute on the clock, "expected [] to deeply equal" the merged notice; with a teardown that didn't wait, the
  story's branch was still there. Both pass with the fix.
- **Proof (in place of 50 full `pnpm test:unit` runs, about 19 hours):** the two merge request files ran 50 times in
  a row while the rest of the server suite ran over and over alongside with a worker per core (CPU 99% on average):
  50 of 50 passed, assertions unchanged, each run 19 to 48 s against 18 s alone. The second criterion is not ticked,
  since the full runs it names were not made.
- **Review fixes:** `merge-request-teardown.test.ts` leaves a held merge running as its test ends, and checks after
  the world's teardown that it ended merged. With the teardown's `await m.merging()` removed it failed 5 of 5 runs:
  the merge ran on after the repository went and ended "not merged" ("Git isn't installed or isn't on the PATH", as
  git couldn't start in the removed folder). `merging()` is now named at the hang guard as "the allowed merges to
  end". The slow-merge test waits until the merge runs its first git command before calling `merging()`.
- 2026-12-21: the user accepted 50 loaded runs of the two merge request test files in place of 50 full unit-test runs.
