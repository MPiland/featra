---
id: BUG-74
type: bug
title: Bug checks stop picking up runs in the server tests
status: Done
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-69-74-bug-checks
pr: null
created: 2026-12-15T03:00:00Z
history:
  - at: 2026-12-15T03:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-15T16:06:41Z
    field: status
    from: New
    to: In Progress
    by: session:bug-69-74
  - at: 2026-12-15T16:31:18Z
    field: status
    from: In Progress
    to: In Review
    by: session:bug-69-74
  - at: 2026-12-15T20:22:55Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-15T20:22:55Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

In CI, `packages/server/test/bug-checks-runs.test.ts` hung: a bug moved to Acceptance never had its checks start, and
the bugs in the tests after it never had their checks finish. Each test timed out at 300 s and failed the Gate. Why the
run didn't start, and why later runs didn't either, is not known.

## Acceptance criteria

- [x] The cause is found: why a bug's own commit to Acceptance didn't start its check run, and why runs for later bugs in the same world never finished.
- [x] A regression test that reproduces it, without depending on timing luck, fails before the fix.
- [x] After the fix, a run that doesn't start or finish can't hold up the checks of other bugs, and no wait is raised.

## Tasks

## Notes

- Run 49444604290 (PR #149 at 911249c6, Gate on Ubuntu). Three tests timed out at 300 s, in order:
  - Line 98, "record nothing for a run whose own commit moved while it ran": it hung at line 106,
    `await w.until(async () => (await runs()) === before + 1)`. The check run for the bug's own commit never started.
    The test only calls `counter.release()` after that wait, so a run that started late would have stayed held.
  - Line 115, "say on Run checks that a bug whose card left its branch isn't in review": `verifiedAt(bug, own)` was
    never seen (line 119).
  - Line 128, "say on Run checks that a bug's branch is gone, once it is deleted": `verifiedAt(bug, own)` was never
    seen (line 132).
- The later two may only be a knock-on of the first: they share one world, and if the held run from line 98 kept the
  checks busy, nothing after it would run. That is a guess to check, not a finding.
- The same server code passed the Gate in runs 49434107084 and 49437369372 (PR #149), and in the local pre-commit hook
  on 911249c6. PR #149 changes no server code. So it is intermittent.
- BUG-69 (bug checks forget a deleted branch on the second ask) is in the same module (`bug-checks.ts`) and the same
  file's last two tests are about a card leaving its branch and a deleted branch. It doesn't look like the cause: the
  first hang is before any branch is deleted or card removed, and BUG-69 is a wrong answer, not a run that never
  starts. Whoever fixes either should read both.
- Found: the test world, not the product. Line numbers here are those on main. The test at line 81 ("run again when a
  story merges") left its bug in Acceptance; every other test parks its bugs. The held commit at line 101 is then a
  new own commit for that bug too, so two held runs start, one per bug, and fill both of the runner's slots
  (`createCommandRunner`, limit 2). The wait at line 106 for exactly one more run misses it whenever both runs count
  within one 20 ms poll, and the gate is only released after that wait, so the two held runs never end (the product's
  10 minute run limit is past the 300 s hang guard). The later tests' checks queue behind them: that is why
  `verifiedAt` was never seen at lines 119 and 132. Shown locally by pausing 4 s after the first run: the count had
  gone up by 2. So the later two were a knock-on of the first.
- Fix: the merge test parks its bug like the others (line 96 after the fix). The held-run test first checks that no
  other bug on the branch is in review (line 103, `bugBranch().inReview()`, which reads the cards with the product's
  `bugChecksApply`), and releases the gate when it ends however it ends (line 104, `onTestFinished`), so a held run
  can't outlive its test and hold up later bugs' checks. Before the fix the new check failed at once with
  `[ 'BUG-4' ]`, without depending on timing. No wait or timeout changed.
- AC3 holds for the tests: a held run ends with its test. In the product a check that hangs still holds one of the two
  shared runner slots until its 10 minute run limit; that is filed as BUG-78, not fixed here.
