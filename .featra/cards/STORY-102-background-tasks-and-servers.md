---
id: STORY-102
type: story
title: Background tasks and servers
status: New
parent: FEAT-14
order: 5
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

As a builder, I see what a chat has running in the background, and stop it.

## Acceptance criteria

- [ ] Environment lists the agent's background tasks that still run, each with what it is and how long it has run
- [ ] It lists the servers Featra started for the chat, each with its address, which opens in the Browser pane
- [ ] Each has Stop, which ends it with everything it started. When it couldn't be stopped, the pane says so
- [ ] The list follows what starts and ends without a click, and says when nothing is running
- [ ] A program that neither Featra nor the chat's agent started is never listed or stopped

## Tasks

- [ ] Read the agent's background tasks, and stop one, behind the provider-neutral interface
- [ ] Servers Featra started, by chat
- [ ] The list in the Environment pane
- [ ] An end-to-end journey: a task is listed, stopped and gone

## Notes

- Decided with the user: only what Featra or the agent started. Other open ports aren't shown.
