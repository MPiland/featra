---
id: BUG-123
type: bug
title: "After a restart, auto-merge says nothing of a story whose folder is missing or in the middle of a rebase"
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
created: 2026-12-28T12:00:00Z
history:
  - at: 2026-12-28T12:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Low priority.** Auto-merge follows a story whose folder is missing, is losing its files, or is off its branch during a
rebase only if it had seen the story ready to merge before that. It keeps that in memory. When Featra starts while the
folder is already in that state, auto-merge doesn't know the story, so the Dev Lead isn't told what it waits for. The
story still merges by itself once its folder is whole again.

## Acceptance criteria

- [ ] After a restart, the Dev Lead is told once what a story that was ready to merge waits for, while its folder is missing
      or in the middle of a rebase
- [ ] A story that wasn't ready to merge isn't named
- [ ] A regression test fails before the fix

## Notes

- Not a small fix: that a story was ready is in its card in the folder, usually not committed, so it can't be read while
  the folder is away. Featra would have to keep the stories it last picked on disk.
- Found by reading, in the review of PR #199. Not reproduced. It is older than that PR; the header of `auto-merge.ts` says
  so for a rebase.
