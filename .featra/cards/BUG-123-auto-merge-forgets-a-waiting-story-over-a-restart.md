---
id: BUG-123
type: bug
title: After a restart, auto-merge says nothing of a story whose folder is missing or in the middle of a rebase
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
created: 2026-12-28T12:00:00Z
history:
  - at: 2026-12-28T12:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-29T14:37:25Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-29T14:37:25Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** Auto-merge follows a story whose folder is missing, is losing its files, or is off its branch during a
rebase only if it had seen the story ready to merge before that. It keeps that in memory. When Featra starts while the
folder is already in that state, auto-merge doesn't know the story, so the Dev Lead isn't told what it waits for. The
story still merges by itself once its folder is whole again.

## Acceptance criteria

- [x] After a restart, the Dev Lead is told once what a story that was ready to merge waits for, while its folder is missing or in the middle of a rebase
- [x] A story that wasn't ready to merge isn't named
- [x] A regression test fails before the fix

## Tasks

## Notes

- Not a small fix: that a story was ready is in its card in the folder, usually not committed, so it can't be read while
  the folder is away. Featra would have to keep the stories it last picked on disk.
- **Fix:** Featra keeps the stories it last saw ready in `auto-merge.json` in its data folder (ADR 0034).
- **Limits:** each restart while the folder is still away tells the Dev Lead once more. A story that stopped being ready
  while Featra was closed, whose folder then went missing, is still named.
- Found by reading, in the review of PR #199. Reproduced on real git for a missing folder and for a rebase: told without
  a restart, nothing after one. It is older than that PR; the header of `auto-merge.ts` says
  so for a rebase.
