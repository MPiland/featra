---
id: BUG-96
type: bug
title: "A long refusal of Stop, Resume or Start is cut off in the story's row"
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
created: 2026-12-24T12:00:00Z
history:
  - at: 2026-12-24T12:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

When Stop, Resume or Start is refused in the Work list, the reason is one line in the story's row that doesn't wrap. A
long one runs past the row's edge, and the rest can't be read there.

## Acceptance criteria

- [ ] A long refusal of Stop, Resume or Start wraps inside the story's row, and all of it can be read
- [ ] The buttons beside it keep their size
- [ ] A check in the real app fails before the fix

## Notes

- Found while fixing the same for Merge and Accept in BUG-93. Those are in `.story-action`; these are in
  `.story-agent`, whose parts don't shrink, so that rule doesn't reach them.
- Measured on a static page with the real stylesheets: Stop's refusal ended at 1115 px in a cell that ends at 398 px.
  Start's and Resume's have the same markup and weren't measured.
