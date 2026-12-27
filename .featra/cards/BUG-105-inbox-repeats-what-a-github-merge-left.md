---
id: BUG-105
type: bug
title: The Inbox can repeat, or keep too long, what a merge on GitHub left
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
created: 2026-12-26T19:18:00Z
history:
  - at: 2026-12-26T19:18:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-27T21:42:56Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-27T21:42:56Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

The Inbox says what stayed after a story's pull request was merged on GitHub. Low severity: it says too much, and Dismiss
removes it.

- With two folders of one repository open as projects, each item is shown twice, once for each project.
- "The story's folder has changes not committed yet" stays after the user commits them, until the folder goes or the item
  is dismissed.

## Acceptance criteria

- [x] With two open projects of one repository, an item is shown once
- [x] An item stops saying that the folder has changes not committed yet once it has none
- [x] An abandoned story leaves no waiting item, also when Abandon fails after its card is Cancelled
- [x] An item Featra removed while its file couldn't be read stays gone once the file can be read
- [x] A test with real git fails before the fix

## Tasks

## Notes

- Found by the review of PR #187 (BUG-94, BUG-100) and reproduced.
- The items are kept by git directory and listed for each project that has it (`all` in
  `packages/server/src/outside-merges.ts`). `stillSo` there looks at whether the folder and the branch are gone, not at
  what the folder has.
- Two more found in the second review, both reproduced and rare. Abandon drops the waiting item last (`story-abandon.ts`),
  so a failure after the card is Cancelled leaves it, and a second Abandon only says that the story is already cancelled.
  Drop it right after the card is recorded. And if the file has been unreadable since Featra started, a removal is only in
  memory, so the old item is back at the next good read (`outside-merges.ts`).
- Fixed: the all-projects Inbox shows an item under the first open project of its repository. The note about changes gives
  way to one that says the folder couldn't be removed once git finds nothing to commit but the story's card; while git
  can't tell, it stays. Abandon drops the item right after the card is recorded, and a cancelled story's waiting item goes
  at the next scan. What changed while the file couldn't be read wins over what the file has.
- With Discard card, a failure while Featra looked how far the feature branch is ahead of GitHub still left the item: that
  look now comes after the drop (review of PR #195).
- A narrow gap stays: if git stops working right after the feature branch has the discarded card's removal, Abandon
  fails before the drop, and the item stays until the user dismisses it.
- Proved on real git by `outside-merges-over.test.ts` and `outside-merges-inbox.test.ts`.
