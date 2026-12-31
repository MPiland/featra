---
id: STORY-38
type: story
title: Find in a chat
status: New
parent: FEAT-14
order: 7
origin: planned
role: developer
agent: claude
model: null
reasoning: null
sessions: []
branch: null
pr: null
created: 2026-11-05T18:26:27Z
history:
  - at: 2026-11-05T18:26:27Z
    field: status
    from: null
    to: New
    by: user
---

## Description

As a builder, I search the open chat for text and jump between matches.

## Acceptance criteria

- [ ] Edit > Find… (Ctrl+F, ⌘F on macOS) opens a find bar over the open chat
- [ ] It finds text in the user's and the agent's messages and in the folded details of what the agent's tools did, ignoring case
- [ ] Matches are highlighted with a count. Find Next (F3, ⌘G on macOS) and Find Previous (Shift+F3, ⇧⌘G) move between them, and unfold the details a match is in
- [ ] New messages don't move the view away from the match
- [ ] Escape closes the find bar and returns focus to the message box
- [ ] Typing stays quick in a long chat

## Tasks

- [ ] Search the chat's data, folded details included
- [ ] The find bar, the highlights and unfolding
- [ ] An end-to-end journey: find a command inside folded details

## Notes

- Decided with the user: Find looks in the folded details too, and opens the match.
