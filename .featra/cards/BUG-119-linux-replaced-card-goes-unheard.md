---
id: BUG-119
type: bug
title: On Linux, later edits to a card that was replaced rather than rewritten aren't noticed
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
created: 2026-12-28T12:00:00Z
history:
  - at: 2026-12-28T12:00:00Z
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

**Medium priority.** On Linux, Node's recursive file watcher keeps watching the old file once a file is replaced. After a
card is saved to a temporary file that is then renamed over it, a later edit of that card in place isn't heard. An agent's
edit may then not show until something else makes Featra read the project. The same happens when `.featra` itself is
replaced at once, as when git switches to a branch without it and back.

## Acceptance criteria

- [x] On Linux, an edit of a card shows by itself after that card was replaced, also after several replacements in a row
- [x] On Linux, an edit of a card shows by itself after `.featra` was replaced at once
- [x] Closing a project while it is being read leaves no file watcher open, and a test fails when that guard is removed
- [x] A regression test fails before the fix

## Tasks

## Notes

- Cause, confirmed on real inotify with Node 22: Node's recursive watcher on Linux watches each file, and not the one that
  takes its place. It hit git's branches too: only the first commit on a branch in the main checkout was heard.
- Fix: on Linux, one watcher for each folder. It is libuv's own, not Node's stand-in, so the Node version doesn't matter.
  300 cards and 10 worktrees: 3,448 kernel watches before, 57 after (with branches
  named like `story/1/x`, which have two folders each).
- The guard on an empty name went: only Node's recursive watcher gave one on Linux.
- Found by the review of PR #196, on real inotify with Node 22: six `sed -i` edits in a row, and only the first was heard.
  It was there before that PR. The Node 24 source has the same logic; not run.
- A part of the fix: when a root's watcher hears a `rename` of `.featra`, end that `.featra` watcher too. That doesn't
  cover one replaced card.
- Before the fix, no test held these guards in `work-watch-targets.ts`: `set.closed` in `rewatch` and in `watchGit`, and
  `name === ""` in `isItself`. Without the first two, 300 closes while the project was being read left 13 watchers open.
  `work-watch-return.test.ts` now holds both; the third went.
- The comment "which costs one scan" on `isItself` is wrong: a child created with the root's name costs two.
- Two cases in `folder-back.test.ts` say that nothing else has the project read, but pass without the parent's watcher.
  `work-watch-return.test.ts` does prove it.
