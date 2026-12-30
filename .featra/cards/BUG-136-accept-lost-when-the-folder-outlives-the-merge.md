---
id: BUG-136
type: bug
title: "An Accept can disappear when a story's folder outlives its merge on GitHub"
status: New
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
---

## Description

**Medium priority.** After a story's PR is merged on GitHub, Featra removes the story's folder. When it can't, for example
because the folder is in use or locked, the user can still accept the story. That Accept is saved in the folder only, and
it's gone once the folder is removed: the story waits for the user again. Knowledge changes accepted with it may be lost
too.

## Acceptance criteria

- [ ] After a merge on GitHub, Accept is saved on the feature's branch even if the story's folder is still there
- [ ] The knowledge changes accepted with it reach the feature
- [ ] Nothing of the Accept is lost when the folder is removed
- [ ] When the mark is refused for another reason than a missing Accept, the message says that reason, and a retry can finish
      a mark that was only half written
- [ ] While a refusal tells the user to remove a locked folder, it says to unlock it first
- [ ] A story merged while it was In Review can be finished from its card, wherever its feature's branch is
- [ ] A regression test fails before the fix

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
- Planned for its own PR, after 0.2.0-alpha.2. Found while fixing BUG-135, and older than it.