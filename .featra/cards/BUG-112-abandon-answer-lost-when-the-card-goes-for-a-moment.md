---
id: BUG-112
type: bug
title: What Abandon or Merge answers is lost when the card goes from its pane for a moment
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
created: 2026-12-27T09:00:00Z
history:
  - at: 2026-12-27T09:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-27T17:59:39Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-27T17:59:39Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

When a story is abandoned or merged, Featra removes its folder. A scan of the project that runs meanwhile can find the
folder's files gone while git still lists it, and takes the story's card as deleted. Its card pane then says that the card
is gone, and drops its buttons. The card comes back a moment later, but what Abandon or Merge answers has nowhere to show:
the user never hears that a folder stayed, that a pull request may still be open, or why it was refused.

Seen as a failed macOS e2e run of PR #192 (`story-pr-signin.spec.ts`: "PR #1 may still be open on GitHub." never showed).
Its trace has the empty card 150 ms before the answer. The bug was already on main.

## Acceptance criteria

- [x] A scan that runs while Featra removes a story's folder still finds the story's card
- [x] A scan that asked git before the removal and reads the files after it still finds the card
- [x] What Abandon and Merge answer, and why they were refused, shows in the card pane even if the card went from it for a moment
- [x] A card that is really deleted goes from its pane, with its actions, and isn't brought back
- [x] A regression test fails before the fix

## Tasks

## Notes

- `kept-cards.ts` keeps a folder's cards from when its removal began, and a scan beside the removal reads there what is
  no longer on disk.
- The pane holds the answers too, since a scan can still miss a card for a moment, as when another program removes the
  worktree. Then the note of a Merge from the story's row in Work can still be lost.
