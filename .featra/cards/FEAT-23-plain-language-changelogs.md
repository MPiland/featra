---
id: FEAT-23
type: feature
title: Plain-language changelogs
status: done
parent: EPIC-4
order: 3
origin: added
created: 2026-12-03T00:00:00Z
history:
  - at: 2026-12-03T00:00:00Z
    field: status
    from: null
    to: approved
    by: user
  - at: 2026-12-03T14:54:23Z
    field: status
    from: approved
    to: active
    by: dev-lead
  - at: 2026-12-04T14:13:45Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-04T14:13:45Z
    field: status
    from: active
    to: done
    by: user
---

## Description

A changelog tells people what changed in words they understand: what was added, changed, fixed or removed. It never lists story or feature titles, ids or PR numbers. Featra keeps its own changelog this way, builds its release notes from it, and tells the agents in users' projects to keep theirs the same way.

The words come from the agent that did the work, written as part of each story and checked at review. Featra calls no model to write them.

Stories, in order: STORY-87 Release notes in plain language; STORY-88 Agents keep a plain-language changelog. STORY-88 reuses the section format STORY-87 sets.

## Depends on

- FEAT-19 Installers (release notes come from its release workflow)
- FEAT-3 Sessions and roles (role presets)
