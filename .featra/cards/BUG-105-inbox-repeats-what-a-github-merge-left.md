---
id: BUG-105
type: bug
title: "The Inbox can repeat, or keep too long, what a merge on GitHub left"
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
created: 2026-12-26T19:18:00Z
history:
  - at: 2026-12-26T19:18:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---
## Description

The Inbox says what stayed after a story's pull request was merged on GitHub. Low severity: it says too much, and Dismiss
removes it.

- With two folders of one repository open as projects, each item is shown twice, once for each project.
- "The story's folder has changes not committed yet" stays after the user commits them, until the folder goes or the item
  is dismissed.

## Acceptance criteria

- [ ] With two open projects of one repository, an item is shown once
- [ ] An item stops saying that the folder has changes not committed yet once it has none
- [ ] A test with real git fails before the fix

## Notes

- Found by the review of PR #187 (BUG-94, BUG-100) and reproduced.
- The items are kept by git directory and listed for each project that has it (`all` in
  `packages/server/src/outside-merges.ts`). `stillSo` there looks at whether the folder and the branch are gone, not at
  what the folder has.
