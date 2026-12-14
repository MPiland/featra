---
id: BUG-64
type: bug
title: Browser preview cleanup can remove another Featra's checkout
status: Done
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-64-preview-sweep-owner
pr: "143"
created: 2026-12-12T18:00:00Z
history:
  - at: 2026-12-12T18:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-14T15:08:49Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-14T15:46:41Z
    field: status
    from: In Progress
    to: Acceptance
    by: dev-lead
  - at: 2026-12-14T22:03:26Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-14T22:03:26Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

When two copies of Featra have the same project open, for example a dev build and the installed app, one copy's browser
preview cleanup can remove the feature preview checkout the other copy is still using.

## Acceptance criteria

- [x] The browser preview cleanup removes only checkouts that are clearly abandoned: their owner process has ended, or they are older than any preview could run.
- [x] A regression test with a real second process fails before the fix.

## Tasks

## Notes

- `browser-preview.ts` `sweep` (STORY-74) removes every `featra-feature-preview-*` checkout.
- STORY-100 solved the same problem for check checkouts with an owner file holding the process id, plus an age limit
  (temp-checkout.ts and its sweep). Reuse that rule rather than writing a second one.
