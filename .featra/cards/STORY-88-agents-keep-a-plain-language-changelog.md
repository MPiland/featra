---
id: STORY-88
type: story
title: Agents keep a plain-language changelog
status: In Progress
parent: FEAT-23
order: 2
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-88-agents-keep-a-plain-language-changelog
created: 2026-12-03T00:00:00Z
history:
  - at: 2026-12-03T00:00:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-04T03:57:01Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
---

## Description

As a builder using Featra, my agents keep my project's CHANGELOG.md in plain language as they finish work, so I can tell others what changed without rewriting it.

## Acceptance criteria

- [ ] The built-in Developer preset tells the agent to add one plain-language line per user-visible change to CHANGELOG.md's Unreleased section, under Added, Changed, Fixed or Removed, with no card titles, ids or PR numbers.
- [ ] The built-in Dev Lead preset tells the agent to check that line at review and to write release notes from the changelog in the same style.
- [ ] Setting up a new project creates CHANGELOG.md with an empty Unreleased section, unless the project already has one, which is left as it is.
- [ ] Presets the user has edited are not overwritten.

## Tasks

- [ ] Reuse STORY-87's section format
