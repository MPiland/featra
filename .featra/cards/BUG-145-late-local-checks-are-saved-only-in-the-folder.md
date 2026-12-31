---
id: BUG-145
type: bug
title: Checks that pass after a merge can be lost with the story's folder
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
  - at: 2026-12-31T20:55:13Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-31T20:55:13Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** A story's checks run on this computer, and its pull request is merged on GitHub while its folder stays, for example because
it's locked. If the checks then pass, the result is saved in that folder only, and it's gone once the folder is removed.
The story reads as not verified again.

## Acceptance criteria

- [x] Checks that pass after the merge, while the story's folder is still there, are saved on its feature's branch too
- [x] The story stays Verified, or Done, once the folder is removed
- [x] A regression test fails before the fix

## Tasks

## Notes

- **Way on today:** Mark done anyway, once the folder is gone.
- `kept-folder.ts` has the safe way to write both cards.
- Split from BUG-136 on 2026-12-30.
