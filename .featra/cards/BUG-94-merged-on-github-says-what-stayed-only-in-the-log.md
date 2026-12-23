---
id: BUG-94
type: bug
title: "A story merged on GitHub outside Featra says what stayed only in the log"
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
created: 2026-12-23T07:00:00Z
history:
  - at: 2026-12-23T07:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---
## Description

When a story's PR is merged on GitHub rather than with Merge in Featra, Featra removes the story's folder and branches
once it notices. If any of them can't be removed, such as a folder in use on Windows, only Featra's log names it. The
user isn't told.

## Acceptance criteria

- [ ] After a merge made outside Featra, the user can see in the app what couldn't be removed
- [ ] Nothing is said when everything was removed

## Notes

- By reading: `merged` in `packages/server/src/story-merge.ts` logs what stayed; `merge-settle.ts` only returns the
  list. Merge and Abandon in Featra say it on screen.
- Found while fixing BUG-90 (PR #181), which left it as it was.
