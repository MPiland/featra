---
id: BUG-89
type: bug
title: "Some chat errors may not be announced while the chat loads"
status: New
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: null
pr: null
created: 2026-12-23T03:00:00Z
history:
  - at: 2026-12-23T03:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

Since BUG-85 a chat is `aria-busy` until its first update, and a screen reader may hold back alerts inside a busy
section. The chat stops being busy while its own alert shows, but not for errors that other parts of it keep: a refused
message or file (`Composer.tsx:122`, `:145`), and Accept, Merge and Stop on a story (`AcceptStory.tsx:42`,
`MergeStory.tsx:42`, `StoryStop.tsx:55`). The time this can happen in is normally very short.

## Acceptance criteria

- [ ] No error shown in a chat is inside a busy section, whichever part of the chat shows it
- [ ] Tests still wait for a chat's first update before looking inside it

## Tasks

- [ ] Break down when picked up

## Notes

- Found in PR #178's re-review by reading the code, not with a screen reader. Making only the transcript busy would cover
  every case; the tests' `findChat` would then have to wait on it instead.
