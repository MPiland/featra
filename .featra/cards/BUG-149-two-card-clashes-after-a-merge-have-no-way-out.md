---
id: BUG-149
type: bug
title: Two clashes between a merged story's two cards can't be settled in Featra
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
created: 2026-12-30T16:00:00Z
history:
  - at: 2026-12-30T16:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-31T20:55:14Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-31T20:55:14Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** After a merge on GitHub, a story whose folder is still there has two cards: one in that folder and one in
its feature. When both changed the same thing, Featra writes nothing and says what to do. In two cases that doesn't help:

- The feature's card was committed at an earlier stage. Moving the story on only says "Changed since you opened it",
  each time.
- An Accept was only half saved, and new knowledge changes were handed in since. Featra says "Make both the same", but the
  card has no way to do that.

## Acceptance criteria

- [x] When the feature's card is at an earlier stage, the user can still move the story on, or is told what to do about it
- [x] When new knowledge changes came in after a half-saved Accept, the user can review and accept them
- [x] When the feature's knowledge changes differ from those the user reviewed in the Inbox, their choices aren't ignored
- [x] A regression test fails before the fix

## Tasks

## Notes

- **Way on today:** edit the card in the feature's branch by hand, or remove the story's folder.
- The first two were reproduced in BUG-136's second review. The third comes from reading only: `approve` in
  `knowledge-inbox.ts` finishes from the branch's card as soon as its hand-in differs, and doesn't look at the user's new
  choices.
- `kept-folder.ts` joins the two cards, and `card-merge.ts` has the rules.
