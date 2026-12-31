---
id: BUG-136
type: bug
title: An Accept can disappear when a story's folder outlives its merge on GitHub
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
created: 2026-12-29T20:00:00Z
history:
  - at: 2026-12-29T20:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-30T23:20:41Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-30T23:20:41Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Medium priority.** After a story's PR is merged on GitHub, Featra removes the story's folder. When it can't, for example
because the folder is in use or locked, the user can still accept the story. That Accept is saved in the folder only, and
it's gone once the folder is removed: the story waits for the user again. Knowledge changes accepted with it may be lost
too.

## Acceptance criteria

- [x] After a merge on GitHub, Accept is saved on the feature's branch even if the story's folder is still there
- [x] The knowledge changes accepted with it reach the feature
- [x] Nothing of the Accept is lost when the folder is removed
- [x] When the mark is refused for another reason than a missing Accept, the message says that reason, and a retry can finish a mark that was only half written
- [x] While a refusal tells the user to remove a locked folder, it says to unlock it first
- [x] A story merged while In Review can be moved to Acceptance by the user on its card, with or without its folder. The move is saved on its feature's branch, and Accept then works (the user, 2026-12-30)
- [x] While it is still In Review, its card says in one sentence that it is already merged and what to do next (the user, 2026-12-30)
- [x] With an open design review, the user can clear it on the card, which moves the story to Acceptance, and is never pointed to a step that is refused (the user, 2026-12-30)
- [x] An edit of the card committed on the feature's branch meanwhile is never lost: both cards' changes are kept, or nothing is written and the user is told what clashes
- [x] When its checks pass after an Accept or a move that was only half saved, doing it again takes the story to Done, and one already left in Acceptance that way can be moved to Done on its card (second review)
- [x] An agent's report never moves a merged story to Acceptance or clears its design review, with or without its folder (second review)
- [x] A merged story reaches Acceptance or Done only with its design review cleared, from any stage, and that move is saved on its feature's branch too (second review)
- [x] A regression test fails before the fix

## Tasks

## Notes

- **Reproduced, on real git:** the Accept is lost. Steps: lock the folder of a story in Acceptance with `git worktree
  lock`. Merge its PR on GitHub, accept the story in Featra, then unlock and remove the folder. The card on the feature's
  branch isn't accepted. Featra tries to remove the folder only when it settles the merge, so the user removes it later.
- **Knowledge changes, tried in PR #204's last review:** after an Accept in the held folder and removing it, they still wait on
  the feature. Accepting again with the review writes them.
- **Way on today:** accept the story again once its folder is gone (BUG-135). Knowledge changes may need writing again.
- **Where:** `story-acceptance.ts` writes only to the card's owner, which is the story's folder while it exists.
  `mark-done.ts` finds the feature's copy with `landedOf`, but marks it only when that copy has the Accept too. Without it,
  Mark done anyway is refused: it names the folder and says to remove it, then to accept the story again. Once Accept
  reaches the feature's copy, that refusal (`MARK_DONE_MESSAGES.folder`) isn't needed any more.
- **From PR #204's last review, all with a locked folder.** `both === false && root` in `mark-done.ts` takes every refusal for a
  missing Accept, also when the feature's copy is already Done (the folder's card was read-only for a moment) or when the
  feature's branch is gone. A story merged while In Review can't be accepted again until the feature's branch is checked out.
- **Tests to add:** `on.markDone.close()` in `services-close.ts`, and `if (!closed)` before the last scan in `mark-done.ts`, have
  no test that fails without them. The refusal test removes the folder without retries, which can fail on Windows.
- **Built:** `kept-folder.ts`. While a merged story's folder is still there, Accept, Mark done anyway and the Inbox's review
  commit the story's card on the branch it merged into, Accept with the knowledge the user keeps, and then write the same
  card in the folder. That card joins the folder's and the branch's (`card-merge.ts`): what only one of them changed since
  the last version both have is kept, so an edit committed on the branch meanwhile isn't lost (found in review). When both
  changed the same thing, nothing is written and the user is told what, and to make both the same. The card is found by its
  id, whatever its file is called there. It is also refused when that branch is gone or its checkout has the card with
  changes not committed. When only the feature got it, the user is told, and doing it again finishes the folder from it.
- **The criterion about a locked folder:** the refusal it was about is gone, so it counts as met. BUG-144 is about the other
  message that names `git worktree remove`.
- **Merged while In Review (the user's decision, 2026-12-30):** the user moves it on, never Featra or an agent, and the card
  tells them it is already merged. `merged-review.ts` has the rules and `merged-move.ts` the commit, which goes through the
  same join. Only the move to Acceptance is offered when nothing has the feature's branch checked out. An open design review
  is cleared first; Clear makes the move. Send back is hidden and refused once a story is merged: what is still wrong is a
  bug. An agent's report that would move the story to Acceptance or clear its design review is refused with what to ask the
  user, with or without its folder; its evidence is still taken.
- **From the second review:** a story accepted and Verified that is still in Acceptance offers Done on its card, also where
  nothing has its feature's branch checked out. A story already in Acceptance or Done isn't asked for its design review again
  when it moves between the two, so one the user moved to Acceptance before the merge isn't stuck.
- **Not covered:** a merge by hand with git that Featra doesn't record. The story then isn't merged for Featra, and its card
  stays as it is. A story merged while still In Progress whose folder is gone can't be moved on either, unless its feature's
  branch is checked out (BUG-148). Two clashes between the two cards have no way out in the app (BUG-149).
- **Accept and Mark done anyway no longer tell the user to remove the folder**, so that text went.
- **Proof:** `accept-outlives-merge.test.ts`, `kept-folder-newer-card.test.ts`, `card-merge.test.ts`,
  `mark-done-refused.test.ts` and, over the socket, `ws-accept-kept-folder.test.ts`. For a story merged while In Review:
  `merged-in-review.test.ts`, `merged-moves.test.ts`, `merged-review.test.ts`, the card's `merged-in-review.test.tsx` and the journey
  `merged-in-review.spec.ts`.
  The two closing tests in `mark-done-refused.test.ts` fail without `on.markDone.close()` and without `if (!closed)`.
- Planned for its own PR, after 0.2.0-alpha.2. Found while fixing BUG-135, and older than it.
