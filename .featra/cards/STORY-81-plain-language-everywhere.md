---
id: STORY-81
type: story
title: Plain language everywhere
status: In Progress
parent: FEAT-21
order: 6
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-81-plain-language
pr: null
created: 2026-11-29T22:30:00Z
history:
  - at: 2026-11-29T22:30:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-02T00:21:53Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
---

## Description

As a builder who isn't an engineer, I can read every screen without knowing tool names, file paths or git jargon.

## Acceptance criteria

- [ ] Tool activity in the chat shows a human label ("Updated STORY-12", "Ran tests"), never an mcp__ name or "Tool said:"
- [ ] YAML front matter, session ids and temp or worktree paths don't show in the chat or the card; the details stay one click away
- [ ] UI copy uses the product's words (merge into the feature, send back) instead of git commands
- [ ] Verified, Proven and the other evidence words explain themselves in a tooltip
- [ ] Every surface passes the critique's minor list: Work truncation, the "0 of 0" row, the Review title, the Back chip, and the stacked focus rings in the switcher

## Tasks

- [ ] Break down when picked up

## Notes

From the whole-app critique of 2026-11-29 (heuristic 2 and the minor observations).
