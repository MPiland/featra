---
id: BUG-89
type: bug
title: Some chat errors may not be announced while the chat loads
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-96-refusals-readable
pr: "188"
created: 2026-12-23T03:00:00Z
history:
  - at: 2026-12-23T03:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-26T22:22:51Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-26T22:22:51Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

Since BUG-85 a chat is `aria-busy` until its first update, and a screen reader may hold back alerts inside a busy
section. The chat stops being busy while its own alert shows, but not for errors that other parts of it keep: a refused
message or file (`Composer.tsx:122`, `:145`), and Accept, Merge and Stop on a story (`AcceptStory.tsx:42`,
`MergeStory.tsx:42`, `StoryStop.tsx:55`). The time this can happen in is normally very short.

## Acceptance criteria

- [x] No error shown in a chat is inside a busy section, whichever part of the chat shows it
- [x] Tests still wait for a chat's first update before looking inside it

## Tasks

- [x] Make only the transcript busy, not the whole chat
- [x] Move the tests' `findChat` to wait on the transcript
- [x] Test an error from each part of a chat that is still loading

## Notes

- Found in PR #178's re-review by reading the code, not with a screen reader. Making only the transcript busy would cover
  every case; the tests' `findChat` would then have to wait on it instead.
- **Fixed that way.** The transcript is empty while it is busy, so no error can be in it then.
- `chat-errors-loading.test.tsx` shows a refused message, file, Accept, Merge and Resume in a chat still loading; all
  five were in a busy section before. Stop is the same component as Resume: a chat still loading offers it only for a
  queued story, which isn't tested.
- `findChat` waits once, as before, for the transcript instead of the chat. The two tests that read the chat's own busy
  state read the transcript's now, and check that the error is in no busy section.
- Not tried with a screen reader.
