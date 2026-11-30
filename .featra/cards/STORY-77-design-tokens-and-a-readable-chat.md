---
id: STORY-77
type: story
title: Design tokens and a readable chat
status: In Progress
parent: FEAT-21
order: 1
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-77-design-tokens-readable-chat
pr: null
created: 2026-11-29T22:30:00Z
history:
  - at: 2026-11-29T22:30:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-11-30T18:15:53Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
---

## Description

As a builder, I read a story's chat in a calm, centred column where agent replies look like formatted text, and every screen shares one spacing, type and corner scale.

## Acceptance criteria

- [ ] tokens.css defines spacing, type size, line height, weight and radius scales, and an on-accent text colour. Every stylesheet uses them; a test fails on a raw px font-size, padding, gap, margin or radius, on a raw white, and on any var() that isn't defined
- [ ] The app bundles its UI font, so text looks the same on Windows, macOS and Linux
- [ ] The transcript and the composer share one centred reading column of at most 760px. Your messages sit at the column's right edge, not the window's
- [ ] Agent replies render markdown: headings, lists, code blocks, inline code, links and tables. Raw markdown symbols don't show
- [ ] A story's opening brief is collapsed to its title, with the full text one click away
- [ ] The composer has a visible frame at 3:1 contrast or more, and every focusable control shows the accent focus ring instead of the browser's default

## Tasks

- [ ] Break down when picked up

## Notes

From the whole-app critique of 2026-11-29 (P0 1, P0 2, P2 7).
