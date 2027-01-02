---
id: BUG-161
type: bug
title: "A new card can get the number of a card whose file is broken"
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
created: 2027-01-02T10:43:38Z
history:
  - at: 2027-01-02T10:43:38Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Low priority.** Featra gives a new story or bug the highest number in use plus one. It doesn't count a card whose file
can't be read and that has no readable copy anywhere else, so a later card can get the same number.

Tried with STORY-30 broken in its own worktree and nowhere else: the next draft got STORY-2 and STORY-3.

## Acceptance criteria

- [ ] A card whose file can't be read still counts, by the number in its file's name, for drafts and for bugs
- [ ] A regression test fails before the fix

## Tasks

## Notes

- Found in BUG-157's last review. It was so before that change, which made cards in missing folders count.
- Where: `takenIds` in `card-lane.ts`. The reviewer's idea: `idFromFileName` when the card can't be parsed.
