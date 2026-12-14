---
id: BUG-63
type: bug
title: A feature's approval can show as ready while its checks still run
status: Done
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-63-approve-while-checks-run
pr: null
created: 2026-12-12T15:00:00Z
history:
  - at: 2026-12-12T15:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-14T15:17:11Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-14T16:00:45Z
    field: status
    from: In Progress
    to: Acceptance
    by: dev-lead
  - at: 2026-12-14T18:24:23Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-14T18:24:23Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

After the feature's checks are run again, the review can show the feature's approval as ready while the checks are
still running. If you click Approve in that window, it records your Accept and then the merge fails with "Checks are
running.".

## Acceptance criteria

- [x] While a feature's checks are running, its approval doesn't show as ready, and Approve isn't offered. (test: packages/server/test/feature-rerun-checks.test.ts::a feature's checks run again (BUG-63) > doesn't offer Approve from the moment Run checks answers until the run ends; apps/desktop/e2e/rerun-feature-checks.spec.ts::Approve is off while a feature's checks run again, then on once they pass)
- [x] An Approve that the merge refuses doesn't leave an Accept recorded on its own. (test: packages/server/test/feature-rerun-checks.test.ts::a feature's checks run again (BUG-63) > refuses Approve while they run, recording no Accept, and offers it again once they pass; the user's call: only a refusal because the checks still run records nothing, every other refusal keeps the Accept as STORY-70 says)
- [x] A regression test reproduces the window and fails before the fix. (test: packages/server/test/feature-rerun-checks.test.ts::a feature's checks run again (BUG-63) > doesn't offer Approve from the moment Run checks answers until the run ends; packages/server/test/feature-rerun-checks.test.ts::a feature's checks run again (BUG-63) > refuses Approve while they run, recording no Accept, and offers it again once they pass)

## Tasks

## Notes

- Found by the STORY-100 developer while writing bug-done.test.ts. `feature.rerunChecks` answers before its run
  finishes, and the review watch can report the approval ready in between.
