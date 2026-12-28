---
id: BUG-115
type: bug
title: When Featra can't read a project, most actions still say the card is gone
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
created: 2026-12-27T22:10:00Z
history:
  - at: 2026-12-27T22:10:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-28T22:09:43Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-28T22:09:43Z
    field: status
    from: New
    to: Done
    by: user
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

- [x] Stop interrupts the running turn even when the card can't be read
- [x] A merge whose project can't be read afterwards says that the story's folder is still there, and merging again makes no second merge commit
- [x] A merge that conflicts doesn't read the project a second time when the first read was refused
- [x] Each of these actions is refused with the scan's own error when the project can't be read
- [x] What an action had already done when a later scan failed is still said as done
- [x] A regression test fails before the fix

## Tasks

## Notes

- Found while fixing BUG-111. Those the description doesn't call reproduced are read from the code, where each reads `null` from
  `WorkWatches.scan` as no card.
- `WorkWatches.read` (`work-watch.ts`) throws the scan's own error. Only the scan an action decides on should use it: one
  after a write would say a finished action failed.
- If the project can't be read just after a merge, `merge-settle.ts` leaves the story's folder and says nothing.
- The conflict's second read is `sendThenRecord`'s one more try (`send-then-record.ts`), which also follows a refused
  `WorkWatches.read`.

**Fixed** (`unreadable-project.test.ts`, `merge-then-unread.test.ts`, `done-then-unread.test.ts`,
`story-merge-conflict-untold.test.ts`):

- Every action that decides on a card uses `WorkWatches.read`. The refusal is a `ProjectUnread`; what was done before it is
  said first. The scan after a write only logs a failure, so a finished action is never said as failed.
- Also covered, as they read the project the same way: Clear of a design review, Send back of a draft, Not yet, a feature's
  Run checks again, knowledge handed in, the Dev Lead's message to a session, and changes marked as handled.
- An agent is told to leave git's record of the folder alone and tell the user, once, also in the notice about a merge.

- The review of PR #200 found more actions that read the project the same way. These say why too: Approve and Reject of a
  draft, a bug reported or filed, a draft an agent writes, a story's Run checks again, a feature's summary, its scenarios and
  its UAT run, Approve and Dismiss of knowledge, Apply and Discard of a copy, Preview and the Browser pane.
- **Stop doesn't wait for a slow read** (`story-stop-late.test.ts`). The card is still marked first. When it isn't marked
  within a second, Stop ends the turn and marks the card after it. Until then the story takes no merge, message or Resume.
- A story stopped before it ever started is said to have left the queue, and to be started again: it has no session.

**Limits:**

- Stop can't mark a card it can't read, so that story has no Resume. Its session goes on with a message, as Stop says.
- When git doesn't answer at all, Stop gives up on the mark 10 seconds after it ended the turn, and the story can be used
  again. Other cards' changes still wait for that git, as they did before.
