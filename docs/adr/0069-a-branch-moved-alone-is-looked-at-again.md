# 0069 — A branch Featra moves alone is looked at again after the move

Date: 2026-12-16 · Status: proposed

## Context

Featra commits a card onto a branch with plumbing, then publishes the commit (ADR 0034, `merge-git`'s `place`): where
a checkout has the branch it fast-forwards there, so the files follow; where none has, it moves the ref alone with
`update-ref refs/heads/<branch> <new> <old>`. Every feature-branch card write goes this way: bug filing, a feature's
changes, the PR record, a merge's settle, UAT results.

The look and the move are two gits (BUG-77). A checkout of the branch made between them, at the old commit, gets the
branch moved under it: its files stay the old commit's, so its next `commit -a` puts the old card back and Featra's
write is lost, with no error. The `<old>` guard catches the branch moving, not a checkout appearing.

Options considered:

- **A worktree-aware git.** `git branch -f` and `git fetch . <new>:<branch>` refuse a branch checked out in any
  worktree, but they look and then write just as Featra does, inside one git, and neither takes an `<old>` guard.
  Git has no "move only while no checkout has it": a checkout takes no lock on the branch it checks out.
- **A lock Featra's own checkouts also take.** It closes the window for Featra's checkouts only. The user's git and
  the agents' git, which make the checkouts this is about, never take it.
- **Look again after the move, and move back.** After `update-ref`, look for a checkout of the branch again. None, or
  one whose index already has the new commit's files (it read the branch after the move): the write stands. One whose
  index doesn't: move the branch back with `update-ref <old> <new>`, guarded the same way, and refuse the write as a
  checkout found first would be. It needs no lock, no wait and no sleep, and it covers every git, the user's too.

## Decision

Look again after the move, and move back (`branch-place.ts`). A checkout found then that hasn't staged what the new
commit changed (the paths `git diff-tree <old> <new>` names, compared with `git diff-index --cached <new>` in it; other
staged files it carries, as a `git switch` keeps them, don't count), or that git can't run in (a folder removed since
it was listed), has the branch moved back, through `moveRefs` (ADR 0066). The write then answers "checkedOut" when it
was bare, else "busy", with nothing changed. It doesn't fast-forward that checkout instead: the write is refused as
the criterion asks, and trying it again takes the found-checkout path.

When git refuses the move back (a lock held through every retry, or any other refusal), the branch is read again. At
the old commit, the write is refused as above. Moved on from the new commit, with it still in its history, the
checkout has committed on top: the write answers "made", and what came after is that checkout's own. Anything else,
the branch still at the new commit under that checkout among it, is never reported as made: `place` throws, saying
the branch couldn't be moved back. A checkout found before the move is handled as before.

## Consequences

- `git worktree add <path> <branch>`, the way Featra and agents check a branch out beside the main checkout, writes
  its HEAD before its files, so a checkout made that way at any moment up to the second look is found. One whose files
  aren't the new commit's gets its branch back where it read it.
- What remains: a `git checkout` or `git switch` of the branch in an existing worktree that reads the branch before
  the move and writes its HEAD after the second look. Git writes that HEAD last, after the files, and holds no lock
  Featra can see, so no git-only check can exclude it. It needs the user's own checkout to be part-way through at the
  moment of a card write; the window was the whole write before (the look, the card commit and the move), and is now
  only a checkout that spans both the move and the second look.
- A commit made in the new checkout between the move and the move back keeps both: the move back is refused, and the
  commit is the user's. A move back git refuses with the branch still at the new commit leaves that checkout's files
  behind its branch, as before this fix, but the write fails with an error instead of answering "made". A checkout
  that reads the branch between the move and the move back has the new files on the old commit: the card shows as a
  change not committed there, and nothing is lost.
- Each move of a branch nobody has checked out costs one more `git worktree list`.
