---
id: STORY-39
type: story
title: Switch to the previous or next chat
status: New
parent: FEAT-14
order: 8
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

As a builder, I move between chats in sidebar order without the mouse.

## Acceptance criteria

- [ ] Go > Previous Chat (Ctrl+Shift+[, ⇧⌘[ on macOS) and Next Chat (Ctrl+Shift+], ⇧⌘]) open the chat above or below in the sidebar, story chats and subagents included
- [ ] It works while the sidebar is hidden and while the user is typing. An unsent message stays in its chat
- [ ] At the first or last chat the item is disabled
- [ ] With no chat open, Next Chat opens the first one

## Tasks

- [ ] One order of chats for the sidebar and these items
- [ ] Menu items and shortcuts
- [ ] An end-to-end journey

## Notes
