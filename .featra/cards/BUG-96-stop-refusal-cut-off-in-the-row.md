---
id: BUG-96
type: bug
title: A long refusal of Stop, Resume or Start is cut off in the story's row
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
created: 2026-12-24T12:00:00Z
history:
  - at: 2026-12-24T12:00:00Z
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

When Stop, Resume or Start is refused in the Work list, the reason is one line in the story's row that doesn't wrap. A
long one runs past the row's edge, and the rest can't be read there.

## Acceptance criteria

- [x] A long refusal of Stop, Resume or Start wraps inside the story's row, and all of it can be read
- [x] The buttons beside it keep their size
- [x] A check in the real app fails before the fix

## Tasks

- [x] Share the rule for Merge's and Accept's refusals with Start's, Stop's and Resume's
- [x] Measure it on a static page, before and after, at three widths
- [x] Refuse a Start and a Resume in the real app, and check that the reason fits at the review and the smallest size

## Notes

- **The rule:** one CSS rule now makes every refusal in a story's row a sentence of its own that wraps (`work-story.css`).
  The copy BUG-92 and BUG-93 each had is one.
- **The same fault, fixed with it:** Stop's and Resume's refusals also ran past the edge in the story's card pane, which
  the board opens, and in the header of its session.
- **Fails first:** measured on a static page with the real stylesheets, at 1280, 640 and 420 px: 24 refusals and rows too
  wide before (Resume's ended at 1580 px in a cell that ends at 1120 px), none after. The buttons' sizes are the same.
- **In the real app:** `start-story.spec.ts` has a folder in the way of the worktree, and `stop-resume-story.spec.ts` a
  card that can't be written. Without the fix, both fail in CI on Windows: Start's reason ended at 1813 px and Resume's
  at 2618 px, in a cell that ends at 653 px (runs 51982909145 and 51982912643).
- Stop's refusal, which has Resume's markup, is only measured on the static page, as are the card pane and the header.
