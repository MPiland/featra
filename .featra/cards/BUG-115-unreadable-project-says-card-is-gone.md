---
id: BUG-115
type: bug
title: When Featra can't read a project, most actions still say the card is gone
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
created: 2026-12-27T22:10:00Z
history:
  - at: 2026-12-27T22:10:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Low priority.** BUG-111 made Start and Merge say why a project can't be read, as when a worktree's registration stays
broken. The other actions still take a failed scan for a card that isn't there: Stop, Resume, Hold, Accept, Send back,
Abandon, saving a card, an agent's report on one, and a feature's Approve and Merge to main. They say that the card or the
branch is gone, which it isn't.

## Acceptance criteria

- [ ] Each of these actions is refused with the scan's own error when the project can't be read
- [ ] What an action had already done when a later scan failed is still said as done
- [ ] A regression test fails before the fix

## Tasks

## Notes

- Found while fixing BUG-111. Not reproduced one by one: read from the code, where each reads `null` from
  `WorkWatches.scan` as no card.
- `WorkWatches.read` (`work-watch.ts`) throws the scan's own error. Only the scan an action decides on should use it: one
  after a write would say a finished action failed.
- If the project can't be read just after a merge, `merge-settle.ts` leaves the story's folder and says nothing.
