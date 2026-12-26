---
id: BUG-100
type: bug
title: A story in the middle of a rebase waits to settle or merge on its own, and nothing says so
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
created: 2026-12-26T12:00:00Z
history:
  - at: 2026-12-26T12:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-26T21:25:00Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-26T21:25:00Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

When a story's pull request is merged on GitHub outside Featra while the story's folder is in the middle of a rebase, the
story isn't shown as merged until the rebase ends, and nothing says so. Low severity: nothing is lost.

With auto-merge on, a story in the middle of a rebase isn't tried either, and nothing says so. A story whose folder is
still on its branch, as in a merge, is: the Dev Lead is told what it waits for (BUG-98).

## Acceptance criteria

- [x] Such a story is shown as merged, or Featra says what it waits for
- [x] With auto-merge on, the Dev Lead is told once that such a story waits, and why
- [x] Its folder stays while the rebase isn't finished
- [x] A test with real git fails before the fix

## Tasks

## Notes

- Found by the review of BUG-98. In the middle of a rebase git lists the folder on no branch, so the feature's copy owns
  the card, and settling does nothing for a story that isn't owned by its worktree (`merge-settle.ts`).
- Auto-merge picks only stories that their own worktree owns (`readyOf` in `auto-merge.ts`). It was so before BUG-98.
- BUG-98 finds that folder for Merge and Abandon (`folderOffBranch` in `story-unfinished.ts`).
- The story isn't settled at once, as git can hold its card, not committed, during a rebase. The Inbox says what it waits
  for, and it settles once that is done (`merged-outside.ts`, ADR 0034). Auto-merge tries it as it last picked it, so the
  Dev Lead is told once for each reason (`auto-merge-ready.ts`).
- Proved on real git by `outside-merges-inbox.test.ts`, `outside-merges.test.ts` and `auto-merge-unfinished.test.ts`.
- Gap, accepted by the Dev Lead: after a restart in the middle of a rebase, neither the Inbox nor the Dev Lead is told until
  the rebase ends. The story then settles or merges as usual.
- The Dev Lead is told again for the same reason and commit when the story stops being ready meanwhile, as when it is moved
  back to In Progress, and then is ready again.
- After the review: an abandoned story has no item, even when git keeps its folder.
