---
id: BUG-137
type: bug
title: "Merge and other actions can go on after Featra closed while they waited for GitHub"
status: New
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
---

## Description

**Low priority.** Some actions ask GitHub first and then read the project again, and don't check whether Featra closed
meanwhile. That read opens the project's index again, so closing Featra can hang or leave files in use.

## Acceptance criteria

- [ ] Once Featra closed, an action that waited for GitHub reads and writes nothing more, unless GitHub already did its part
- [ ] A merge that GitHub made is still settled, at the latest when Featra starts again
- [ ] A regression test fails before the fix

## Tasks

## Notes

- **Only read in the code, not reproduced:** `story-merge.ts`, `merge-settle.ts`, `feature-merge.ts` and
  `story-abandon.ts` have no check for closing.
- **Seen elsewhere:** the same in the read of the features' PRs made a test hang about once in 20 runs. That one
  (`feature-refresh.ts`) and Mark done anyway (`mark-done.ts`) are fixed, and show how.
- Found while fixing BUG-135, and older than it. Planned after 0.2.0-alpha.2.
