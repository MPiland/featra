---
id: BUG-95
type: bug
title: A stale copy is missing for a moment while Featra puts it back, so its flag can go too early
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
created: 2026-12-23T08:00:00Z
history:
  - at: 2026-12-23T08:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-27T02:34:11Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-27T02:34:11Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

When the user clicks "Apply to owner" on a card edited outside its owner, Featra puts the stale copy back with
`git restore`. Git deletes the file and then writes it. A scan in between finds no copy there.

What a user could see: the "Edited outside its owner" flag goes before the copy is back. For that moment the card's file
is missing from the folder, and git, or an editor with the file open, shows it as deleted.

Found when E2E (Ubuntu) failed on PR #180 (BUG-88), which doesn't change this code.

## Acceptance criteria

- [x] A scan never sees the copy missing while it's put back
- [x] The row's flag changes only once the copy is back
- [x] A regression test fails before the fix

## Tasks

- [x] Look for other causes of the missing file
- [x] Put the copy back with one rename, for Apply to owner and Discard
- [x] Look at the copy again just before it changes

## Notes

- **Proved:**
  - CI run 51269121704, job 158369379540: `apps/desktop/e2e/work-list.spec.ts:109` expected no change to main's copy of
    STORY-2 after "Apply to owner", and got `D .featra/cards/STORY-2-card.md`. The flag had already gone. The other 127
    tests passed.
  - The app's own command, `git restore --source=HEAD --staged --worktree`, run in a small repository on Windows while a
    script watched the file: it was missing at some point in 60 of 60 restores.
- **Likely, not proved:** a scan fell in that gap, found no stale copy, and the flag went. The spec then asked git
  before the file was written. The spec's failure wasn't reproduced, and the restore wasn't timed on Ubuntu.
- **From BUG-88's reviewer, for and against:**
  - For: `D ` after the spec's trim means the file was missing from the folder but still in the index, which fits a
    restore in progress.
  - Against: in the trace the flag was gone by 521 ms and `git status` started after 532 ms, so the file was missing for
    at least about 11 ms. The longest gap in 40 restores on a Windows PC was 0.73 ms (median 0.39 ms). A stalled runner
    could explain that, but nothing shows it.
  - It isn't known whether the file ever came back.
- So look for other causes too before fixing this one.
- The code: `restore` in `packages/server/src/repo-git.ts`, called by `apply` in `copy-actions.ts`. "Discard" calls the
  same `restore`, so it's probably exposed too; that's untested.
- The job's artifacts `e2e-ubuntu-logs` and `e2e-ubuntu-traces` were saved from the run. The app's log for this test shows
  nothing unusual.
- **Fix:** git writes the committed version, through its own filters, in a temporary folder at the top of the checkout,
  and a rename puts it in place. The index goes first, so when git is refused neither file has changed. The owner is
  written only once git's copy is ready, right before the rename. An edit made meanwhile is kept, and the user is told
  (`restore-file.ts`, `copy-actions.ts`). Tests: `copy-put-back.test.ts`, which holds real git in the middle of its write.
- **Other causes looked at:**
  - The watch scans 50 ms after the owner is written, just as `git restore` started. So a slow runner puts a scan right
    at the gap. That explains the timing, not a gap of 11 ms.
  - The file is missing for as long as a filter of the project runs (proved), but the spec has no filter.
  - When what is applied equals the copy, the flag goes as soon as the owner is written. The spec's texts differ. The two
    writes now follow each other at once, so only a scan already running could see that.
- **Not proved:** what kept the file missing for about 11 ms on the runner, and whether it came back.
- **After the review of PR #190** (`copy-put-back-edges.test.ts`, with real git; the disk is stood in for only where
  another program holds the file):
  - With `core.autocrlf` or `eol=crlf` and nothing staged, the card put back stayed modified for git, with no difference
    to show. Its index entry is now put there anew.
  - A read-only card on Windows is put back.
  - When the copy can't be put back after the owner has the edit, the user is told just that. The row goes, so what was
    said stays until Dismiss. That screen is proved by a component test only: a journey can't hold a file open to order.
  - A crash halfway leaves a folder that git neither lists nor commits (`info/exclude`).
- **Stays:** an edit made while git updates the index is kept, but a different version the user had staged is dropped by
  then, as it was before. That is so too when a later step fails and the copy isn't put back.
