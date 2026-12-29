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
- [ ] A regression test fails before the fix

## Tasks

## Notes

- **Reproduced, on real git:** the Accept is lost. Steps: lock the folder of a story in Acceptance with `git worktree
  lock`. Merge its PR on GitHub, accept the story in Featra, then unlock and remove the folder. The card on the feature's
  branch isn't accepted. Featra tries to remove the folder only when it settles the merge, so the user removes it later.
- **Only read in the code, not tried:** the knowledge changes. They seem to be committed on the story's own branch, after
  its merge, so the feature wouldn't get them.
- **Way on today:** accept the story again once its folder is gone (BUG-135). Knowledge changes may need writing again.
- **Where:** `story-acceptance.ts` writes only to the card's owner, which is the story's folder while it exists.
  `mark-done.ts` finds the feature's copy with `landedOf`, but marks it only when that copy has the Accept too. Without it,
  Mark done anyway is refused: it names the folder and says to remove it, then to accept the story again. Once Accept
  reaches the feature's copy, that refusal (`MARK_DONE_MESSAGES.folder`) isn't needed any more.
- Planned for its own PR, after 0.2.0-alpha.2. Found while fixing BUG-135, and older than it.