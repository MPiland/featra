---
id: BUG-116
type: bug
title: "On Linux, a worktree's folder that was away isn't watched again once it's back"
status: New
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-111-broken-registration
pr: https://github.com/MPiland/featra/pull/196
created: 2026-12-28T00:17:00Z
history:
  - at: 2026-12-28T00:17:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Medium priority.** On Linux, when a worktree's folder is deleted or moved away and later put back, Featra no longer
hears changes in it. An edit of a card there doesn't show until something else makes Featra read the project. Auto-merge
can leave a story unmerged: if the project is read while only part of the folder is back, it drops the story and
nothing brings it back.

## Acceptance criteria

- [x] Once a worktree's folder is back, an edit of a card in it shows by itself
- [x] Auto-merge merges the story once its folder is back, also when the project was read halfway through
- [x] A regression test fails before the fix

## Notes

- Found by PR #196's Gate (run 52191132624): `folder-missing-beside.test.ts` got one notice where it expected two. It was
  there before that PR: with main's sources, a scan forced halfway through the copy gives the same result.
- Checked with Node on Linux: after its folder is deleted, an `fs.watch` watcher gives no error, and hears nothing once
  the folder is back. `work-watch-targets.ts` kept that watcher, as the scan still names the folder. On Windows the
  watcher ends itself, so the next scan starts a new one. macOS wasn't checked.
- Fixed: a scan ends the watchers of folders that aren't there, and one that finds them again starts new ones.
- The test had a gap of its own: it copied the folder back file by file and then let only its fake clock go on. The
  folder now comes back in one step, and the project is read as the clock goes on.
- `folder-back.test.ts` proves both, with a file watcher that goes silent as Linux's does, on every system.
- Two tests' silent watchers sat on git's folder of worktrees before it existed, which a real one can't. Their repositories
  now have a worktree from the start; no assertion changed.
- Left: a folder deleted and put back before the scan that follows the deletion (about 50 ms) keeps its silent watcher.
