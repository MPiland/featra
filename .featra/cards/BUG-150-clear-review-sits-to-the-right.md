---
id: BUG-150
type: bug
title: Clear review sits to the right of the text above it
status: Done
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
created: 2026-12-30T12:00:00Z
history:
  - at: 2026-12-30T12:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-31T20:55:15Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-31T20:55:15Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** On a story's card that waits for its design review, "Clear review" doesn't line up with the text above it: it sits a little to the right.

Actions on a story's row and card share a left margin that separates them from what is before them on the same line. Here the button is on a line of its own, so the margin only pushes it in.

Seen in the screenshots of BUG-136.

## Acceptance criteria

- [x] "Clear review" starts where the text above it starts
- [x] A regression test fails before the fix

## Tasks

## Notes
