---
id: STORY-101
type: story
title: Comment on changed lines
status: New
parent: FEAT-14
order: 2
origin: planned
role: developer
agent: claude
model: null
reasoning: null
sessions: []
branch: null
pr: null
created: 2026-12-31T22:23:21Z
history:
  - at: 2026-12-31T22:23:21Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

As a builder, I comment on lines of a change and send my comments to the agent together.

## Acceptance criteria

- [ ] A comment can be put on one line or several, with the mouse or the keyboard. It shows at its lines, and in the chat's message box with the file and line numbers
- [ ] Comments collect there, each can be edited or removed, and nothing is sent until the user sends the message
- [ ] The agent gets one message with the user's own text and, for each comment, the file, the lines, the code they were on and the comment
- [ ] Comments can be added while the agent is busy, and wait until the user sends them
- [ ] When the lines have changed since, the comment stays, with the code it was made on, and says so
- [ ] A chat that can't take messages, such as a merged story's, doesn't offer comments and says why

## Tasks

- [ ] A line comment as an item of the chat's draft, beside the Browser pane's annotations
- [ ] Comments in the Changes pane
- [ ] An end-to-end journey: two comments reach the agent in one message

## Notes

- Decided with the user: comments collect and the user sends them, as annotations do.
