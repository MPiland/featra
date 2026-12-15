---
id: BUG-70
type: bug
title: Merge can still stay on Merging for seconds on Windows
status: New
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
created: 2026-12-14T21:48:04Z
history:
  - at: 2026-12-14T21:48:04Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

On Windows, a story's Merge button can keep saying "Merging..." for seconds after the merge has finished and the row
shows Merged. BUG-62 removed a likely contributor from the tests, but the slow step isn't known.

## Acceptance criteria

- [ ] The Merge button goes away promptly once the merge and its cleanup finish, on every platform.
- [ ] A regression test reproduces the slow step and fails before the fix.

## Notes

- Follows BUG-62, which took the push's housekeeping out of the tests' stand-in for GitHub and made each step of a
  merge's settle log when it takes SLOW_MS (1 s) or more.
- Waits on a repeat: a main.log line `Settling <id>: <step> took N ms` names the step. Candidates the BUG-62 trace
  didn't rule out: the wait for the card lane before settling, and the scans.
- If a repeat logs no such line, the wait is outside the settle (the merge before it, or the answer's way back to the
  client), and the next step is timing those.
- 2026-12-15, no repeat yet. No E2E (Windows) job failed in any CI run that has the timing lines (commit 978a64d7,
  from the BUG-62 branch runs through main run 49452042319, every attempt). The Windows E2E failures in that span
  (runs 49380854298, 49385336145, 49417031032) were other specs on heads without the timing code, and their main.log
  files have no `Settling` line. CI keeps main.log only for a failed test, so a passing run can't show a settle that
  was slow but under 5 s.
- Local timings (Windows, git 2.55, the real merge and settle over a bare remote): each git call takes 40 to 50 ms and
  the settle runs about 25 of them one after another; the call answered about 2.35 s after it started, the final scan
  took 170 to 205 ms and the delete-push about 90 ms. Nothing came near 1 s.
- Possible contributor, fixed as BUG-75: a merge's `git fetch` (and Featra's commits and fast-forwards) started git's
  housekeeping, which Windows runs in the foreground, so a merge in a repository with gc due waited for a gc. It runs
  before the card is written, while BUG-62's trace stalled after the branches were gone, so it doesn't explain that
  run.
- Another possible contributor, in e2e and test fixtures only: a push to a local bare remote runs the remote's
  receive-pack `gc --auto` (`receive.autogc`), which a `-c` on the push can't turn off. Merge pushes at merge-git.ts:247,
  github-prs.ts:62 and 65 and feature-facts.ts:135, so a Windows e2e merge can wait for the fixture remote's gc. A real
  remote such as GitHub runs its own.
