---
id: STORY-103
type: story
title: Context, connected tools and skills
status: New
parent: FEAT-14
order: 6
origin: planned
role: developer
agent: claude
model: null
reasoning: null
sessions: []
branch: null
pr: null
created: 2026-12-31T22:23:21Z
history:
  - at: 2026-12-31T22:23:21Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

As a builder, I see what a chat's agent has to work with: how full its context is, and which tools and skills it has.

## Acceptance criteria

- [ ] Environment shows the chat's context use, with what takes the space, and the total agrees with the one under the message box
- [ ] It lists the chat's MCP servers with their state. One that failed or needs a sign-in says so
- [ ] It lists the skills the agent has
- [ ] Before the agent has started it says that these show once it has. What an agent's provider doesn't report is left out
- [ ] It only shows them; nothing is turned on, off or changed there

## Tasks

- [ ] Read them from the agent behind the provider-neutral interface
- [ ] The sections in the Environment pane
- [ ] An end-to-end journey with a connected and a failed MCP server

## Notes

- Plugins are shown with FEAT-17.
