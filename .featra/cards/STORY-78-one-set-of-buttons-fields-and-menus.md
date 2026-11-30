---
id: STORY-78
type: story
title: One set of buttons, fields and menus
status: In Progress
parent: FEAT-21
order: 3
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-78-one-set-of-controls
pr: null
created: 2026-11-29T22:30:00Z
history:
  - at: 2026-11-29T22:30:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-11-30T22:16:29Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
---

## Description

As a builder, I can tell at a glance which action is the main one, which is risky, and which is minor, and every field and menu behaves the same.

## Acceptance criteria

- [ ] One Button component with primary, secondary, ghost and danger variants at two sizes (28 and 32px). Every button in the app uses it
- [ ] Each action group has at most one primary button. Accept, Merge, Approve and Send are primary; Abandon, Delete and Discard are danger
- [ ] No native select remains; every choice list uses Featra's own dropdown, which works by keyboard
- [ ] Text fields, text areas and dropdowns share one style for rest, hover, focus, disabled and error
- [ ] Icon-only buttons have a tooltip and an accessible name; buttons with a shortcut show it in the tooltip

## Tasks

- [ ] Break down when picked up

## Notes

From the whole-app critique of 2026-11-29 (P1 3, P2 7).
