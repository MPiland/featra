---
id: BUG-77
type: bug
title: A card write can move a branch under a checkout made at that moment
status: Done
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: null
pr: null
created: 2026-12-15T17:30:00Z
history:
  - at: 2026-12-15T17:30:00Z
    field: status
    from: null
    to: New
    by: session:bug-72-73
  - at: 2026-12-16T09:10:00Z
    field: status
    from: New
    to: In Progress
    by: session:bug-77
  - at: 2026-12-16T09:30:00Z
    field: status
    from: In Progress
    to: In Review
    by: session:bug-77
  - at: 2026-12-16T17:09:13Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-16T17:09:13Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

When Featra writes a card on a branch that isn't checked out, it moves the branch with `update-ref`. If the user (or a
session) checks the branch out in the moment between Featra's check and that move, the branch moves under the new
checkout. Its files stay as they were, so the next `commit -a` there puts the old card back and Featra's change is lost.

## Acceptance criteria

- [x] A regression test reproduces it: a checkout of the branch is made after `place` has found none and before its `update-ref`. The test fails before the fix, because the branch moves under that checkout.
- [x] Featra never moves a branch that a checkout has, unless that checkout's files move with it. If a checkout appears in that window, the card write is "busy" or "checkedOut", with nothing changed, as a checkout found earlier would make it.
- [x] The fix doesn't raise a wait or add a sleep.

## Tasks

## Notes

- Code: `packages/server/src/merge-git.ts`, `place` (about lines 136-146). It calls `checkoutOf(top, branch)`. When
  that finds no checkout, it later runs `update-ref refs/heads/<branch> <commit> <old>`. The two steps aren't atomic.
  The `<old>` guard catches the branch moving, but not a new checkout of it at the same commit. `commitCardOn` (and so
  every feature-branch card write: PR record, merge settle, UAT results) goes through `place`.
- Found while fixing BUG-72. Run 49385336145 shows the same shape from the other side: a test's side-worktree commit
  raced the app's `update-ref` on `feature/2-ship` ("cannot lock ref 'HEAD'"). Git's ref lock turned that one into an
  error. In the order this card describes, there is no error, only a silent revert.
- Not yet seen in a user's project. It needs a checkout made within milliseconds of a card write.
- Found: reproduced in `packages/server/test/merge-git-late-checkout.test.ts` with real git: the git run checks the
  branch out (`git worktree add`) just before Featra's `update-ref`. Before the fix the write answered "made" where
  "busy" (and, bare, "checkedOut") was expected, and the branch had moved under the new checkout. Git has no "move
  only while no checkout has it": a checkout takes no lock on its branch, and `branch -f` or `fetch .` look and write
  in two steps too.
- Fix: `place` moved to `packages/server/src/branch-place.ts` (ADR 0069). After the `update-ref`, it lists the checkouts
  again. A checkout of the branch that hasn't staged the paths Featra's commit changed (its other staged files don't
  count), or that git can't run in, gets the branch moved back (`update-ref <old> <new>`, through `moveRefs`), and the
  write answers "checkedOut" when bare, else "busy". A checkout that read the branch after the move has the new files,
  and the write stands. If git refuses the move back, the branch is read again: "made" only once that checkout has
  committed on top of Featra's commit, refused when it is back at the old commit, otherwise the write throws instead of
  answering "made". No lock, wait or sleep.
- What remains: a `git checkout` or `git switch` in an existing worktree that reads the branch before the move and
  writes its HEAD after the second look. Git writes that HEAD last and holds no lock, so nothing git offers can see
  it. `git worktree add` writes its HEAD first, so it is found.
