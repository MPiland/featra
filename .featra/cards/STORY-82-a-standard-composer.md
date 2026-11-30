---
id: STORY-82
type: story
title: A standard composer
status: In Progress
parent: FEAT-21
order: 2
origin: added
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-82-standard-composer
pr: null
created: 2026-11-30T00:00:00Z
history:
  - at: 2026-11-30T00:00:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-11-30T20:32:42Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
---

## Description

As a builder, I write to an agent in a composer laid out the way other ADEs lay theirs out: one framed box I type in, with Send inside it, and small session controls underneath.

## Acceptance criteria

- [ ] The composer is one framed box. The text area fills it, and the Send button sits inside the box at its bottom right
- [ ] Send is a round icon button with an accessible name. While the agent works it becomes Stop, in the same place
- [ ] Enter sends and Shift+Enter starts a new line. Send is disabled while the box is empty
- [ ] The box keeps a left slot for + and a right slot for the mic, next to Send, so FEAT-22 adds them without moving anything. No dead buttons show until then
- [ ] Below the box, one small row holds the session controls: one model menu, Mode, Role and the context meter
- [ ] The model menu shows the model and reasoning level together, like "Opus · High". It lists the models first, then the reasoning levels in their own section; one pick changes one value
- [ ] Role and Mode are small menus in that row, with the same behaviour as today (Role only changes where it can today)
- [ ] The controls row and the box share the chat's reading column, and nothing in the row wraps at 1280px

## Tasks

- [ ] Break down when picked up

## Notes

- Added 2026-11-30 at the user's request: "model picker, mode, and role should be small below chat box similar to Codex and Claude. +, enter/stop button, and mic go inside the chat box with + on left."
- Featra's own styling; the layout is the common pattern, not a copy of any one product's look.
- Built after STORY-77 (tokens, reading column, composer frame). The + and mic come in FEAT-22.
