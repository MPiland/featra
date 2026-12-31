---
id: BUG-141
type: bug
title: A Hold while a story's folder is coming back can end its merging on its own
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
created: 2026-12-30T12:00:00Z
history:
  - at: 2026-12-30T12:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-31T14:49:18Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-31T14:49:18Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** Auto-merge waits for a story's folder that is missing files. While the user holds the story, Featra forgets
that it was waiting. A file that is only half written when the hold is released then counts as a change that isn't
committed. That goes on the card, and the story no longer merges on its own at that commit, even once the file is whole.
It is what BUG-127 describes for a Stop.

To reproduce, with a story that can merge on its own:

1. Remove files from its folder, and let auto-merge try once.
2. Hold the story.
3. Put the files back, one of them half written, and release the hold.
4. Let auto-merge try, then finish the file.

## Acceptance criteria

- [x] Holding and releasing a story, at the same commit, doesn't make Featra forget that it waits for the folder
- [x] The story merges on its own once its files are whole again
- [x] A regression test fails before the fix

## Tasks

## Notes

- Found by the review of PR #207 (BUG-127). It is older than that PR.
- In `auto-merge.ts`, `consider` drops the wait (`waits.only`) once a held story is no longer picked.
- Fixed so: a story that only the user's hold keeps from merging still waits for what it waited for. One moved back to
  work is forgotten, as before.
- Tests: `auto-merge-held-away.test.ts`.
