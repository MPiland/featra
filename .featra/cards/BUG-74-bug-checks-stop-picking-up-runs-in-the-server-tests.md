---
id: BUG-74
type: bug
title: Bug checks stop picking up runs in the server tests
status: In Progress
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-69-74-bug-checks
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
---

## Description

In CI, `packages/server/test/bug-checks-runs.test.ts` hung: a bug moved to Acceptance never had its checks start, and
the bugs in the tests after it never had their checks finish. Each test timed out at 300 s and failed the Gate. Why the
run didn't start, and why later runs didn't either, is not known.

## Acceptance criteria

- [ ] The cause is found: why a bug's own commit to Acceptance didn't start its check run, and why runs for later bugs
      in the same world never finished.
- [ ] A regression test that reproduces it, without depending on timing luck, fails before the fix.
- [ ] After the fix, a run that doesn't start or finish can't hold up the checks of other bugs, and no wait is raised.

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
