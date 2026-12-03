---
id: STORY-85
type: story
title: Dictate a message
status: In Progress
parent: FEAT-22
order: 2
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-85-dictate-a-message
pr: null
created: 2026-11-30T00:00:00Z
history:
  - at: 2026-11-30T00:00:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-03T00:55:46Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
---

## Description

As a builder, I click the mic in the composer and speak my message, and the words land in the box for me to edit and send.

## Acceptance criteria

- [ ] On Windows and macOS a mic button sits inside the composer box, next to Send, with an accessible name and a tooltip. Linux has no built-in dictation, so there the mic isn't shown
- [ ] Clicking it focuses the box and starts the operating system's dictation where the system lets an app start it
- [ ] Where it can't start it, the mic shows how to start dictation on that system in one short line (for example, "Press Win+H to dictate")
- [ ] Dictated text goes into the box at the cursor and is never sent on its own
- [ ] Featra records no audio itself, downloads nothing, and calls no model

## Tasks

- [ ] Break down when picked up

## Notes

Added 2026-11-30. The user chose the operating system's dictation over a local speech model.
