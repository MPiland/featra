---
id: BUG-142
type: bug
title: Stories wait without a word when their feature's folder is emptied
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
  - at: 2026-12-31T14:49:19Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-31T14:49:19Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** A feature's branch is checked out in a folder of its own. Everything in that folder but `.git` is deleted,
while the folder itself is still there. Stories of the feature that are ready to merge on their own then wait, and nobody
is told: there is no notice to the Dev Lead and nothing in the log. A folder that is gone altogether is named (BUG-126).

To reproduce:

1. Check out a feature's branch in a folder of its own, with a story that is ready to merge on its own.
2. Delete everything in the feature's folder except `.git`.
3. Let auto-merge try.

## Acceptance criteria

- [x] The Dev Lead is told once which folder is missing its files, and what to ask the user
- [x] The story merges on its own once the files are back
- [x] The known issue about it in `docs/testers.md` is taken out
- [x] A regression test fails before the fix

## Tasks

## Notes

- Found by the review of PR #207 (BUG-126). It is older than that PR.
- The scan has such a feature in `lost`, not in `away`, and `readyOf` in `auto-merge-ready.ts` only asks for `away`.
- Fixed so: a feature's folder without the card that its last commit has counts as missing files (`feature-folder.ts`).
- Tests: `auto-merge-feature-folder.test.ts`.
