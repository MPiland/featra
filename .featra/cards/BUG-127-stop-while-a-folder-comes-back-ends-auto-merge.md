---
id: BUG-127
type: bug
title: A Stop while a story's folder is coming back can end its merging on its own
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
created: 2026-12-28T21:00:00Z
history:
  - at: 2026-12-28T21:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-30T16:40:39Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-30T16:40:39Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** Auto-merge waits for a story's folder that is missing files. If a try is refused for a passing reason in
between, such as a Stop, Featra forgets that it was waiting for the folder. A file that is only half written at the next try
then counts as a change that isn't committed. That goes on the card, and the story no longer merges on its own, even once the
file is whole. Without the Stop, the same steps end in a merge.

To reproduce, with a story that can merge on its own:

1. Remove files from its folder, and let auto-merge try once.
2. Have a try refused by a Stop on the story.
3. Put a file back half written, let auto-merge try, then finish the file.

## Acceptance criteria

- [x] A refusal that isn't about the folder, at the same commit, doesn't make Featra forget that it waits for the folder
- [x] The story merges on its own once its files are whole again
- [x] A Stop doesn't take a note about missing files off the card
- [x] A regression test fails before the fix

## Tasks

## Notes

- Found by the review of PR #200, in `auto-merge.ts` (`failed`, `noteMissing`) with `merge-retry.ts` (`folder`).
- By reading, any other passing refusal does the same.
- The criteria are proved by `auto-merge-partly-back.test.ts` and `merge-retry.test.ts`, whose new tests failed before the
  fix. The merge now tells auto-merge when it has seen every file of the commit in the folder. Only that ends the wait and
  takes the note off the card.
