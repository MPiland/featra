---
id: BUG-103
type: bug
title: A refused story action shows the system's own error text
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: high
sessions: []
branch: claude/bug-103-plain-refusals
pr: https://github.com/MPiland/featra/pull/189
created: 2026-12-26T18:31:40Z
history:
  - at: 2026-12-26T18:31:40Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-27T01:23:11Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-27T01:23:11Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** When the disk or git stops a story action, the user reads the system's own text. Resume said "EPERM:
operation not permitted, rename '...' -> '...'", and Start said "git worktree failed: Preparing worktree (new branch
'...') fatal: '...' already exists". Neither says in plain words what couldn't be done or what to do about it.

Found while fixing BUG-96, which made all of that text readable.

## Acceptance criteria

- [x] A refused Start names the folder in the way and says what to do about it
- [x] When a card's file can't be written, Stop, Resume, Hold, Accept, Merge and Abandon say which action didn't finish, which file it was and what to do
- [x] The system's or git's own text goes to the log, not the screen, when Featra words the error itself
- [x] An error that Featra doesn't recognise keeps the system's or git's words, after a plain first sentence
- [x] A regression test fails before the fix

## Tasks

- [x] One shared place that words file and git errors
- [x] Use it where the server answers a request, and in Start
- [x] Tests over the real socket, and a journey in the app

## Notes

- **Where:** `plain-error.ts` in `packages/server/src`, used by `respond` in `ws-server.ts`.
- Windows says EPERM both for a file that another program has open and for a read-only one, so the message names both.
- An action that failed may have done some of its work, so the message says "Couldn't finish", never that nothing
  changed.
- With git in another language, a folder in the way of Start keeps git's own words after "Git couldn't do its part",
  with no advice. Running that `git worktree add` in English would run the project's own `post-checkout` hook in that
  language setting too, so it isn't done.
- No message says to delete what is in the way: Featra hasn't looked inside, and it may be a story's old folder.
- Found while testing Merge: when a merge conflicts and the card can't be written, Featra said the story "is back in In
  Progress" though its card hadn't moved. It now says that it couldn't be moved back, and why. When the session couldn't
  be told, it says that too, and to write to it: Resume may not be offered on such a story, and wouldn't mention the
  conflict. With auto-merge on, the card's history says what happened but never names a path on this computer.
- The same raw text in drafts, copies and a merge after UAT is BUG-106.
- **Not included:** a story's worktree folder that was deleted is BUG-102. The notes a card shows after a PR couldn't be
  opened or its checks couldn't run still show the system's text.
