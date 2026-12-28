---
id: BUG-116
type: bug
title: On Linux, a worktree's folder that was away isn't watched again once it's back
status: Done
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
  - at: 2026-12-28T02:54:35Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-28T02:54:35Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Medium priority.** On Linux, when a worktree's folder is deleted or moved away and later put back, Featra no longer
hears changes in it. An edit of a card there doesn't show until something else makes Featra read the project. Auto-merge
can leave a story unmerged: if the project is read while only part of the folder is back, it drops the story and
nothing brings it back.

## Acceptance criteria

- [x] Once a worktree's folder is back, an edit of a card in it shows by itself, also when it was moved rather than deleted, and when nothing else has Featra read the project
- [x] Auto-merge merges the story once its folder is back, also when the project was read while only the folder's `.git` file was there
- [x] A regression test fails before the fix

## Tasks

## Notes

- Found by PR #196's Gate (run 52191132624): `folder-missing-beside.test.ts` got one notice where it expected two. It was
  there before that PR: with main's sources, a scan forced halfway through the copy gives the same result.
- Checked with Node on Linux: after its folder is deleted, an `fs.watch` watcher gives no error, and hears nothing once
  the folder is back. `work-watch-targets.ts` kept that watcher, as the scan still names the folder. On Windows the
  watcher ends itself, so the next scan starts a new one. macOS wasn't checked.
- Fixed: a scan ends the watchers of folders that aren't there. While a working tree's folder is missing, its parent is
  watched for that one name, so its return is heard and the next scan starts new watchers. That ends once the folder is
  back or git no longer lists the worktree.
- The first fix left out the parent. The review of PR #196 found on real Linux that a folder moved away and back with `mv`
  was then no longer heard, where it had been before, as Linux's watchers follow a moved folder.
- Linux does tell a watcher once that its own folder was moved or deleted, by the folder's own name. Featra now ends its
  watchers of that folder and scans, so a folder swapped for another at once is watched again too.
- Checked on real Linux (WSL, Node 22) with the review's probe: moved, deleted, swapped at once and half back are all
  heard, with the same number of watchers after as before.
- Whether a folder is there is no longer a synchronous read in the watch, so a slow network drive doesn't hold up the
  server there. A scan's own check of a merging story's folder (`work-scan.ts`) and `fs.watch` itself still are.
- The test had a gap of its own: it copied the folder back file by file and then let only its fake clock go on. The
  folder now comes back in one step, and the project is read as the clock goes on.
- `folder-back.test.ts` and `work-watch-return.test.ts` prove this on every system, with a file watcher that follows a
  moved folder and goes silent after a deletion as Linux's does.
- Two tests' silent watchers sat on git's folder of worktrees before it existed, which a real one can't. Their repositories
  now have a worktree from the start; no assertion changed.
- Left: when the folder's parent is missing too, as on an unplugged drive, its return isn't heard. The next read of the
  project finds it.
- Left: BUG-118. When only part of the folder's files are back as auto-merge tries the story, it isn't tried again once
  they all are.
