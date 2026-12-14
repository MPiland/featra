---
id: BUG-63
type: bug
title: A feature's approval can show as ready while its checks still run
status: New
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
created: 2026-12-12T15:00:00Z
history:
  - at: 2026-12-12T15:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

After the feature's checks are run again, the review can show the feature's approval as ready while the checks are
still running. If you click Approve in that window, it records your Accept and then the merge fails with "Checks are
running.".

## Acceptance criteria

- [ ] While a feature's checks are running, its approval doesn't show as ready, and Approve isn't offered.
- [ ] An Approve that the merge refuses doesn't leave an Accept recorded on its own.
- [ ] A regression test reproduces the window and fails before the fix.

## Notes

- Found by the STORY-100 developer while writing bug-done.test.ts. `feature.rerunChecks` answers before its run
  finishes, and the review watch can report the approval ready in between.
