---
id: STORY-84
type: story
title: Attach images and files
status: In Progress
parent: FEAT-22
order: 1
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-84-attach-images-and-files
pr: null
created: 2026-11-30T00:00:00Z
history:
  - at: 2026-11-30T00:00:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-02T15:39:24Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
---

## Description

As a builder, I attach a screenshot or a file to my message with +, by pasting, or by dropping it on the composer, and the agent receives it with my message.

## Acceptance criteria

- [ ] + at the left inside the composer box opens the system file picker. Pasting an image and dropping files on the composer attach them too
- [ ] Each attachment shows as a chip above the text, with a thumbnail for images, its name, and a remove button
- [ ] On Send, images reach the agent as images and other files as files the agent can read, through the provider's own message format; nothing is sent to a model by Featra itself
- [ ] The sent message in the transcript shows its attachments, and an image opens larger on click
- [ ] A file that is too large or of a kind the provider can't take is refused with a short reason, before Send

## Tasks

- [ ] Break down when picked up

## Notes

Added 2026-11-30 at the user's request ("Where's our + button to add attachments?").
