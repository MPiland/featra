---
id: FEAT-14
type: feature
title: Session panes
status: active
parent: EPIC-3
order: 13
origin: planned
created: 2026-11-05T17:13:05Z
history:
  - at: 2026-11-05T17:13:05Z
    field: status
    from: null
    to: draft
    by: user
  - at: 2026-12-31T22:24:08Z
    field: status
    from: draft
    to: approved
    by: user
  - at: 2026-12-31T22:24:08Z
    field: status
    from: approved
    to: active
    by: dev-lead
---

## Description

What a builder needs beside a chat: what it changed, a terminal in its folder, where its work stands and what it has
running, plus finding text in a chat and moving between chats.

- Changes and Environment share the right side with the card, one at a time. The Browser pane can stay beside them.
- Terminal is a strip under the chat and can stay open with any of them.
- Environment shows state. It has no Commit, Push or Pull.
- Featra lists and stops only what it or the chat's agent started.

Stories, in order: STORY-26 Changes pane; STORY-101 Comment on changed lines; STORY-27 Terminal pane; STORY-28
Environment pane; STORY-102 Background tasks and servers; STORY-103 Context, connected tools and skills; STORY-38 Find
in a chat; STORY-39 Switch to the previous or next chat. STORY-101 builds on STORY-26, and STORY-102 and STORY-103 build
on STORY-28.

## Depends on

- FEAT-3 Sessions and roles
- FEAT-6 PRs, CI, merges and bugs
