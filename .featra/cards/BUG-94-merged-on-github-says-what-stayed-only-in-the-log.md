---
id: BUG-94
type: bug
title: A story merged on GitHub outside Featra says what stayed only in the log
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
created: 2026-12-23T07:00:00Z
history:
  - at: 2026-12-23T07:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-26T21:25:00Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-26T21:25:00Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

When a story's PR is merged on GitHub rather than with Merge in Featra, Featra removes the story's folder and branches
once it notices. If any of them can't be removed, such as a folder in use on Windows, only Featra's log names it. The
user isn't told.

## Acceptance criteria

- [x] After a merge made outside Featra, the user can see in the app what couldn't be removed
- [x] Nothing is said when everything was removed

## Tasks

## Notes

- By reading: `merged` in `packages/server/src/story-merge.ts` logs what stayed; `merge-settle.ts` only returns the
  list. Merge and Abandon in Featra say it on screen.
- Found while fixing BUG-90 (PR #181), which left it as it was.
- What stayed is now an Inbox item with Dismiss, also after a restart (`outside-merges.ts`, ADR 0034). It goes by itself
  once nothing it says is still so. Fixed with BUG-100, which uses the same item.
- Proved on real git by `outside-merges-inbox.test.ts` (the server as the window calls it) and `outside-merges.test.ts`,
  and in the window by `outside-inbox.test.tsx` and the journey in `auto-merge-fails.spec.ts`.
- Gaps, accepted by the Dev Lead: an item stays until Dismiss if the folder's parent folder was deleted too, or if it names
  a branch on GitHub. What auto-merge's own merge leaves is only in the log when the story has no Dev Lead.
- Gaps on their own card (BUG-105): two open projects of one repository show the item twice, and "has changes not committed
  yet" stays after the user commits them, until the folder goes or Dismiss.
- After the review: a story that Merge in Featra merged while its PR was being read isn't settled again, nor given an item.
  A Dismiss that can't be saved says so and keeps the item. An item that the file couldn't take is shown, and saved with
  the next change. Proved by `outside-merges-beside.test.ts`.
