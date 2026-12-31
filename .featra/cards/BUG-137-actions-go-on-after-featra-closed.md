---
id: BUG-137
type: bug
title: Merge and other actions can go on after Featra closed while they waited for GitHub
status: Done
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
created: 2026-12-29T22:00:00Z
history:
  - at: 2026-12-29T22:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-31T14:49:18Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-31T14:49:18Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** Some actions ask GitHub first and then read the project again, and don't check whether Featra closed
meanwhile. That read opens the project's index again, so closing Featra can hang or leave files in use.

## Acceptance criteria

- [x] Once Featra closed, an action that waited for GitHub reads and writes nothing more, unless GitHub already did its part
- [x] A merge that GitHub made is still settled, at the latest when Featra starts again
- [x] A regression test fails before the fix

## Tasks

## Notes

- **Only read in the code, not reproduced:** `story-merge.ts`, `merge-settle.ts`, `feature-merge.ts` and
  `story-abandon.ts` have no check for closing.
- **Seen elsewhere:** the same in the read of the features' PRs made a test hang about once in 20 runs. That one
  (`feature-refresh.ts`) and Mark done anyway (`mark-done.ts`) are fixed, and show how.
- Found while fixing BUG-135, and older than it. Planned after 0.2.0-alpha.2.
- Reproduced: git was started again after closing, for a merge, an abandon and the feature's merge.
- Fixed in one place, not per action: once closed, `work-watch.ts` scans nothing and `gh-run.ts` starts no `gh`. Every
  action reads the project again after it asked GitHub, so it stops there. The PR reads at the next start settle a merge
  that GitHub made.
- A merge made on this computer that closing cut off stayed unsettled when auto-merge was off. Auto-merge's first look now
  settles it, and merges nothing else.
- `gh` could still be started while closing waited for something: a feature's PR was opened then (CI caught it once), and a
  merge that runs on its own was asked for. Now none is started from the moment closing begins (`services-close.ts`,
  `feature-end.ts`). Closing doesn't wait for the reads of PRs under way: that could take as long as GitHub does.
- The reads of CI's test report and the checks of the sign-in and of whether the repo is public (`ci-report.ts`,
  `github-detect.ts`) didn't look at closing at all. Now they do.
- Closing still waits for the one `gh` call that an auto-merge is in: BUG-153.
- Tests: `close-github-wait.test.ts`, `close-local-merge.test.ts`, `feature-close.test.ts`, `ci-report.test.ts`,
  `github-sign-in-detect.test.ts`.
