---
id: BUG-60
type: bug
title: A settings text field can lose an edit made while it mounts
status: Done
parent: FEAT-24
order: 8
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-58-updates-use-system-proxy
pr: "127"
created: 2026-12-07T06:00:00Z
history:
  - at: 2026-12-07T06:00:00Z
    field: status
    from: null
    to: Acceptance
    by: dev-lead
  - at: 2026-12-07T08:05:52Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-07T08:05:52Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

Every Settings text field (`AutoSaveText`) has an effect that follows the stored value. It also ran when the field
mounted, and React runs a commit's effects after the commit. An edit made in between was put back by that late effect,
which still saw the text from before the edit. So a field edited the moment it appeared could show the stored value
again, or the stored value with the typed text after it ("http://localhost:5173nope" for "nope"). The effect now does
nothing until the value given from outside changes.

## Acceptance criteria

- [x] An edit made after a Settings text field appears and before its effects run is kept, and later typing shows as typed.
- [x] A regression test fails before the fix: `packages/client/test/components/auto-save-mount.test.tsx` makes the edit from a sibling's layout effect, so it always lands between the commit and the field's effects (before the fix: `expected 'http://localhost:5173' to be ''`).

## Tasks

## Notes

- Found by BUG-58's CI (Gate, run 47750927790): `settings/field-save-refused.test.tsx` read
  "http://localhost:5173nope" for "nope". Fixed on BUG-58's branch (PR #127).
- No CHANGELOG line: a person can't type within that gap.
