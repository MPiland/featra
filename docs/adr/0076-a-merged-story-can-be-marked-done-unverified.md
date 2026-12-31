# 0076 — The user can mark a merged story done though it isn't verified

Date: 2026-12-29 · Status: proposed

## Context

A story becomes Done once the user has accepted it and its checks have passed (ADR 0004). Someone can merge its PR on
GitHub without that pass: a check failed, none ran, or the checks run on this computer and the merge removed the
story's folder. The work is then in the feature for good. The story stayed in Acceptance and its feature could never
finish (BUG-133). Cancelled would be untrue, and Abandon is refused, as the story is merged.

## Decision

- **The user may mark such a story done anyway.** Its card says why it isn't verified and offers the button there. It
  asks once. The user chose this over counting the story as verified, or finishing it by itself.
- **Only the user can.** It is a call of the window's own (`story.markDone`), not a tool any agent has.
  `checkTransition` still refuses Done without Verified, so no other way leads there.
- **Only once its checks are over.** In CI: the PR was read, and its checks failed or none ran. On this computer: the
  last run failed, or there is no folder left to run them in. While checks run, GitHub isn't read or Featra can't tell
  where the checks run, it isn't offered. The click reads all of it again before it writes.
- **It never reads as verified.** The history gets `done-anyway`, with why it wasn't verified, just before the move to
  Done, both by the user. The ladder leaves Verified empty below Accepted. That is an exception to ADR 0054, in which a
  step reaches every step below it, and it also holds while the story waits for the user, as for any story or bug in
  review that isn't Verified (BUG-140, ADR 0054).
- **A later pass still counts.** Featra goes on asking CI about the merged commit, less and less often. Once it passes,
  the story is Verified, and the card no longer mentions the decision; the history keeps it.
- **The write goes where the card is**: the checkout of the feature's branch, or a commit of the card alone when that
  branch isn't checked out (`doneAnywayMessage`).
- **Where the story's folder outlived the merge, both cards count** (BUG-136). They are joined from the last version they
  share, item by item, so what only one of them changed is kept. That card is committed on the feature's branch first and
  then written in the folder, so nothing goes with the folder. When both changed the same thing, nothing is written and
  the user is told what to make the same. Accept, the Inbox's review and the move below are written the same way. When
  only the first half was written, the user is told so, and doing it again finishes it.
- **The user can always go on from there** (BUG-149).
  - The joined card is never at an earlier stage than the folder's, which is the one the user sees: a merged story isn't
    moved back. When it was cancelled in the feature, nothing is written: the user sets this card to Cancelled too and
    moves it back, which is a later choice than the feature's, so it stands.
  - A knowledge change waits until one of the cards is done with it. So changes handed in after a review that reached
    only the feature are reviewed and written next, and the review saved before stands. That review keeps the ids of what
    it was about on the card, as a change that was reworded or not kept can't be recognised by what was written.
  - A review of other changes than the feature's card has, or one that says otherwise than a review already saved there,
    isn't used, in the Inbox or at Accept, and the user is told so. The folder's card then lists what still waits, so
    the next one works.
- **Checks that ran on this computer are saved on both cards too** (BUG-145), as nothing can run them again once the
  folder is gone. When the feature's card can't take them, they are saved in the folder only, and the log says why. CI's
  result isn't saved twice: it is read from GitHub again.
  - They count only for a commit that has everything that was merged: the pull request's merged head, or a commit in the
    feature's history that has that head or the merge's own commit in its own. A fix that was never merged, an older
    commit, or a folder with changes that aren't committed doesn't count, nor does a run where that can't be told.
  - A run that doesn't count is saved on neither card, as the next Accept would take it from the folder to the feature.
    The Checks section shows it with why it wasn't saved, and the story stays "Not verified".
- **A story takes its Verified into the feature by the same rule** (BUG-152). When a pull request that someone else merged
  settles, a pass of another commit is taken off the card, also when Featra can't tell. The story then goes back from
  Done to Acceptance, keeps the user's Accept, and can be marked done anyway.
  - A commit that differs from the merged head in cards alone counts, here and in the kept folder: its code is the same.
  - A merged head that has the feature merged into it since counts too, as after GitHub's Update branch: merging the story
    without that click gives the same code. Git proves it, not the commit's message. From the merged head back to the
    checked commit, each commit is a merge of the one before with a commit the feature had before this merge, with
    exactly the files `git merge-tree` makes of the two without a conflict, or changes cards alone. A conflict resolved
    by hand, another change in the merge, or another branch's work doesn't count. This holds for checks that run on this
    computer, also in the kept folder. CI checks the merged head itself, so its own word on it stands.
  - Merge settings of git on this computer, such as a merge driver, can make git build other files here than GitHub did.
    Featra then misses the Update branch. The story waits in Acceptance; it is never wrongly Done for that.
  - Update branch by rebase doesn't count: it makes the story's commits anew, and none of them is such a merge.
  - The merged head is often not on this computer, so it is fetched, for at most 15 seconds. Without it, or with a git
    older than 2.38, Featra can't tell.
  - When CI passed the merged head, that pass is recorded in its place, so the story stays Done. When CI can't be read
    then, the story is Done by itself once it can.
  - While Featra closes, GitHub is asked for nothing more, so nothing is known of a pass it hasn't asked about yet. The
    card then stays as it is, and the story settles when Featra starts again.
  - A merge that Featra makes itself isn't judged again: it only merges a commit whose checks it just saw pass.
  - A card that doesn't say which commit its Verified was for keeps it: older versions didn't write it, and git may not
    have said. Taking it off would undo stories that may well have passed, and nothing could tell them apart.
- **A story merged before it reached Acceptance is moved on by the user** (the user, 2026-12-30), from In Review or any
  earlier stage (BUG-148). Its card says that it is already
  merged and what to do next. The move to Acceptance is the one edit such a card takes when its feature's branch isn't
  checked out; it is a commit of the card there. An open design review is cleared by the user first, which makes the move;
  a story in an earlier stage is moved to In Review for that.
  Featra doesn't move it by itself, and no agent can, with or without its folder: a report that moves it on or
  clears its design review is refused with what to ask the user. Reports of evidence, tasks and notes are still taken.
- **A merged story reaches Acceptance or Done only with its design review cleared**, whatever stage it comes from. Those
  moves are written the same way as an Accept. One that waits in Acceptance with nothing missing for Done, because a save
  was cut short, is moved to Done by the user on its card.
- **A bug in review is moved on the same way** (BUG-146) where its feature's branch isn't checked out: by the user, on its
  card, which says what to do next, as a commit of the card there. An agent may move a bug as before.
- **A merged story isn't sent back.** Its work is in the feature, so what is still wrong is a bug. A failed UAT still
  reopens a finished story (ADR 0064).

## Consequences

- A feature can finish with a story whose checks never passed. Its card and its row in Work say so.
- Reopening the story ends the decision: it then needs its checks, or a new one.
- Local checks that didn't fail can still be run while the story's folder is there, so the button isn't offered then.
