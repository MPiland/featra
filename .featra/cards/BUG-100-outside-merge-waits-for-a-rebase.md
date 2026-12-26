---
id: BUG-100
type: bug
title: "A pull request merged on GitHub isn't settled while its story is in the middle of a rebase"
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
created: 2026-12-26T12:00:00Z
history:
  - at: 2026-12-26T12:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

When a story's pull request is merged on GitHub outside Featra while the story's folder is in the middle of a rebase, the
story isn't shown as merged until the rebase ends, and nothing says so. Low severity: nothing is lost.

## Acceptance criteria

- [ ] Such a story is shown as merged, or Featra says what it waits for
- [ ] Its folder stays while the rebase isn't finished
- [ ] A test with real git fails before the fix

## Notes

- Found by the review of BUG-98. In the middle of a rebase git lists the folder on no branch, so the feature's copy owns
  the card, and settling does nothing for a story that isn't owned by its worktree (`merge-settle.ts`).
- BUG-98 finds that folder for Merge and Abandon (`folderOffBranch` in `story-unfinished.ts`).
