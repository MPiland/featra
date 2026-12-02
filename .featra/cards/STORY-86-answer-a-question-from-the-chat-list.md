---
id: STORY-86
type: story
title: Answer a question from the chat list
status: In Progress
parent: FEAT-21
order: 7
origin: added
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-86-answer-from-chat-list
pr: null
created: 2026-12-01T08:00:00Z
history:
  - at: 2026-12-01T08:00:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-02T04:40:47Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
---

## Description

As a builder, when a chat is waiting on my answer, I can answer it from the chat list without opening the chat.

## Acceptance criteria

- [ ] Hovering a chat in the sidebar that has a pending question, or focusing it by keyboard, shows a card with the chat's title, the question, and its options as buttons
- [ ] Choosing an option answers the question exactly as answering it in the chat does; the card closes and the chat's waiting mark clears
- [ ] Where the question allows a free answer, the card has a reply box that sends it with Enter
- [ ] A question the card can't answer in one step (several questions or multi-select) shows Open chat instead of the options
- [ ] The card is keyboard reachable, closes on Escape and pointer leave, and returns focus to the chat row
- [ ] A chat without a pending question shows no card

## Tasks

- [ ] Break down when picked up

## Notes

Requested by the user on 2026-12-01, while FEAT-21 was in progress (added scope). Featra's own look: do not copy another product's hover card styling. Pending tool approvals in the same card are a possible follow-up, not in this story.
