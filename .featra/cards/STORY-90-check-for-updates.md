---
id: STORY-90
type: story
title: Check for updates
status: In Progress
parent: FEAT-24
order: 2
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-90-check-for-updates
pr: null
created: 2026-12-05T14:07:33Z
history:
  - at: 2026-12-05T14:07:33Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-06T15:30:06Z
    field: status
    from: New
    to: In Progress
    by: developer
---

## Description

As someone using Featra, I want to check for an update when I choose, and to turn automatic checks off, so I control
when Featra looks.

## Acceptance criteria

- [ ] Help → Check for updates checks now and shows the result: "Featra is up to date", the download's progress, or
      what went wrong in plain words.
- [ ] App settings have a "Check for updates automatically" switch, on by default. Turned off, Featra checks only
      when asked.
- [ ] A check asked for while one is running doesn't start a second one.
- [ ] The roadmap's "Help menu links" item no longer lists Check for Updates.
- [ ] CHANGELOG.md has a plain-language line under Unreleased.

## Tasks

- [ ] The Help menu item and its result
- [ ] The app setting, read by the update service
- [ ] Tests: the setting and the single-check rule (unit), and an e2e journey for the menu item against a local feed

## Notes

- Builds on STORY-89's update service.
