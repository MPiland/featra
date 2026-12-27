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

**Medium priority.** BUG-111 made Start and Merge say why a project can't be read, as when a worktree's registration stays
broken. The other actions still take a failed scan for a card that isn't there: Stop, Resume, Hold, Accept, Send back,
Abandon, saving a card, an agent's report on one, and a feature's Approve and Merge to main. They say that the card or the
branch is gone, which it isn't.

The worst of them, reproduced by the review of PR #196:

- **Stop** says "That card is gone." while the agent keeps running.
- **A local merge** after which the project can't be read is reported as a clean one. The story's folder stays, its card
  still says In Review, and nothing is logged. Merging it again makes a second merge commit.
- **A merge that conflicts** reads the project twice in the card lane, about 10 seconds, and every card write waits.

Abandon's check and saving a card were reproduced too: they say "gone" and change nothing.

## Acceptance criteria

- [ ] Stop interrupts the running turn even when the card can't be read
- [ ] A merge whose project can't be read afterwards says that the story's folder is still there, and merging again makes
      no second merge commit
- [ ] A merge that conflicts doesn't read the project a second time when the first read was refused
- [ ] Each of these actions is refused with the scan's own error when the project can't be read
- [ ] What an action had already done when a later scan failed is still said as done
- [ ] A regression test fails before the fix

## Tasks

## Notes

- Found while fixing BUG-111. Those the description doesn't call reproduced are read from the code, where each reads `null` from
  `WorkWatches.scan` as no card.
- `WorkWatches.read` (`work-watch.ts`) throws the scan's own error. Only the scan an action decides on should use it: one
  after a write would say a finished action failed.
- If the project can't be read just after a merge, `merge-settle.ts` leaves the story's folder and says nothing.
- The conflict's second read is `sendThenRecord`'s one more try (`send-then-record.ts`), which also follows a refused
  `WorkWatches.read`.
