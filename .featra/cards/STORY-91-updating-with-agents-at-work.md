---
id: STORY-91
type: story
title: Updating with agents at work
status: Done
parent: FEAT-24
order: 3
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-91-updating-with-agents-at-work
pr: "124"
created: 2026-12-05T14:07:33Z
history:
  - at: 2026-12-05T14:07:33Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-06T18:00:19Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-06T18:44:42Z
    field: status
    from: In Progress
    to: In Review
    by: developer
  - at: 2026-12-06T20:47:45Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-06T20:47:45Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

As someone with agents at work, I want Restart to update to warn me before it stops them, and to offer to wait, so an
update never cuts off an agent's work by surprise.

## Acceptance criteria

- [ ] With agents working, Restart to update asks first, saying how many are working, for example "2 agents are working. Restart anyway?", with Restart anyway, Restart when they finish and Cancel.
- [ ] Restart when they finish restarts once no agent is working, and the title bar shows that it is waiting. It can be cancelled.
- [ ] With no agents working, Restart to update restarts straight away, as in STORY-89.
- [ ] An agent waiting on you counts as working only while its turn is running; the count matches what the chat list shows as working.
- [ ] CHANGELOG.md has a plain-language line under Unreleased.

## Tasks

- [x] The busy count from the server's chats
- [x] The prompt and the waiting state
- [x] Tests: the count and the wait (unit), and an e2e journey with a working chat

## Notes

- Builds on STORY-89's Restart to update.
