---
id: STORY-79
type: story
title: Evidence first on the card
status: In Progress
parent: FEAT-21
order: 4
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-79-evidence-first
pr: null
created: 2026-11-29T22:30:00Z
history:
  - at: 2026-11-29T22:30:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-01T02:58:26Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
---

## Description

As a builder, I open a card and see first how far its evidence goes (Reported, Verified, Proven, Accepted), with one clear set of actions and colours that never contradict each other.

## Acceptance criteria

- [ ] The card pane header shows the title at the large type size and the evidence ladder as a stepper. The ladder also leads the story's Work row
- [ ] A criterion an agent ticked without a passing linked test shows as Reported, not as done
- [ ] Where evidence is missing, the card says what's missing and offers the action that supplies it
- [ ] The card's actions sit in one bar: the stage's main action, then secondary ones, then a More menu
- [ ] Each status tone means one thing across the app: active isn't the warning colour, and no colour is shared by two meanings. A test checks the tone map has no duplicates
- [ ] PR state and story stage never contradict each other on one card

## Tasks

- [ ] Break down when picked up

## Notes

From the whole-app critique of 2026-11-29 (P1 5, P1 6). The ladder is Featra's own idea, so it leads the card.
