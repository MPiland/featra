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
  branch isn't checked out (`doneAnywayMessage`). Where the story's folder outlived the merge, both copies get it. It is
  refused, and nothing written, while the feature's copy lacks the user's Accept (BUG-136): the mark would go with the
  folder.

## Consequences

- A feature can finish with a story whose checks never passed. Its card and its row in Work say so.
- Reopening the story ends the decision: it then needs its checks, or a new one.
- Local checks that didn't fail can still be run while the story's folder is there, so the button isn't offered then.
