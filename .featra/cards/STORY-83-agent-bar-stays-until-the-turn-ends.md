---
id: STORY-83
type: story
title: The agent bar stays until the turn ends
status: In Progress
parent: FEAT-10
order: 5
origin: added
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-83-agent-bar-until-turn-ends
pr: null
created: 2026-11-30T15:00:00Z
history:
  - at: 2026-11-30T15:00:00Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-11-30T15:00:00Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
---

## Description

As a builder watching an agent use the Browser pane, I see "Agent is using the browser" for the whole of the agent's turn, not flickering on and off between its actions, so I always know who has the pane.

## Acceptance criteria

- [ ] The bar shows from the agent's first browser call in a turn and stays between its calls until that turn ends
- [ ] The bar clears when the turn ends, when the chat is stopped, when its browser tools are switched off, and when its session ends or its server restarts
- [ ] Input from the user in the pane while the bar shows, between calls too, pauses the agent as today: the bar says "You have the browser. The agent is paused." with Hand back
- [ ] A paused pane stays paused after the turn ends, until the user hands it back or the agent's tools are switched off
- [ ] Another chat's turn ending never clears the bar of the chat still driving the pane

## Tasks

- [ ] Break down when picked up

## Notes

- Added 2026-11-30 from the user's STORY-40 answer: the bar clears when the agent's turn ends. STORY-40 clears it after each call.
- The guards that stop the page navigating to a host the user didn't allow still run only around the agent's calls (ADR 0050); only the bar and the pause cover the whole turn.
