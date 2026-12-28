---
id: BUG-120
type: bug
title: Auto-merge forgets a story while its folder is being deleted, so nobody hears that the folder is missing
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
created: 2026-12-28T07:00:00Z
history:
  - at: 2026-12-28T07:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-28T17:56:11Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-28T17:56:11Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** A folder is deleted file by file. If Featra reads the project when the story's card is gone from its
folder but the folder is still there, the card counts as deleted by its owner and is in no list auto-merge gets, so
auto-merge forgets the story. When the rest of the folder is gone too, auto-merge only follows stories it still knows:
the Dev Lead never hears that the folder is missing, and nothing is tried again. The story still merges by itself once
its folder is back.

## Acceptance criteria

- [x] The Dev Lead is told once that the story's folder is missing, also when Featra read the project while only the card was gone
- [x] The story merges by itself once its folder is back
- [x] A regression test fails before the fix

## Tasks

## Notes

- Fix: a scan names the cards that only their owner's folder has lost (`Scan.lost`), and auto-merge remembers a story it
  had picked while its card is one of them. It isn't tried in that state. A card deleted in a commit isn't one of them.
- A story can really be left like this in the app: nobody is told, and nothing tries again, for as long as the folder is
  away.
- Found by CI on PR #199, where a test on Linux waited for the message until it timed out. The same time-out was seen
  once on Windows on another branch. The code is older than that PR: the same order, forced, fails every time on main
  before it.
- Not the cause, each tried on Linux: the chats changing before Featra had finished looking, and a folder that had lost
  only its `.git` or only its source files. The message came in all of those.
