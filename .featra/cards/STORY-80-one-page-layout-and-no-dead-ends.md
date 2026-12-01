---
id: STORY-80
type: story
title: One page layout and no dead ends
status: In Progress
parent: FEAT-21
order: 5
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-80-one-page-layout
pr: null
created: 2026-11-29T22:30:00Z
history:
  - at: 2026-11-29T22:30:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-01T14:46:05Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
---

## Description

As a builder, every page I open has the same frame, and nothing in the main navigation leads to an empty placeholder.

## Acceptance criteria

- [ ] Setup, Settings, Review and Inbox share one centred page container and page header. Work and the board stay full width
- [ ] Inbox has a header, readable rows, and a designed empty state that says what will appear there
- [ ] Artifacts and Plugins are hidden from the main navigation until they're built
- [ ] Settings saves the same way on every field (no mix of auto-save and a Save button)
- [ ] Every surface is captured in a dark-theme screenshot run as well as light

## Tasks

- [ ] Break down when picked up

## Notes

From the whole-app critique of 2026-11-29 (P1 4, P2 8).
