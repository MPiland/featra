---
id: FEAT-22
type: feature
title: Attachments and dictation
status: done
parent: EPIC-2
order: 14
origin: added
created: 2026-11-30T00:00:00Z
history:
  - at: 2026-11-30T00:00:00Z
    field: status
    from: null
    to: draft
    by: user
  - at: 2026-11-30T14:00:00Z
    field: status
    from: draft
    to: approved
    by: user
  - at: 2026-12-02T15:39:24Z
    field: status
    from: approved
    to: active
    by: dev-lead
  - at: 2026-12-03T03:41:11Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-03T03:41:11Z
    field: status
    from: active
    to: done
    by: user
---

## Description

Give the composer the two inputs other ADEs have: a + button to attach images and files to a message, and a mic button to dictate instead of typing. Both sit inside the composer box (+ on the left, the mic next to Send), in the slots STORY-82 leaves for them.

Dictation uses the operating system's own dictation, so it costs no tokens and needs no download.

Stories, in order: STORY-84 Attach images and files; STORY-85 Dictate a message. They don't depend on each other.

Built after FEAT-21.

## Depends on

- FEAT-21 Whole-app polish (STORY-82 lays out the composer slots)
