---
id: BUG-52
type: bug
title: Evidence-files scan-count test fails under a loaded gate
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
created: 2026-12-02T23:00:00Z
history:
  - at: 2026-12-02T23:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

`packages/server/test/evidence-files.test.ts`, "reads from the watch's last scan, so a screen of screenshots doesn't
rescan every card", failed twice on 2026-12-02 under the full local pre-commit gate with "expected 2 to be 1". It
passed when run alone and on the retries.

The test counts scans while a real work watch is running. A likely cause is a late file event under load that starts a
second scan, but this is not confirmed. STORY-84 found it and does not touch the evidence or watch code.

## Acceptance criteria

- [ ] The cause is found and recorded in Notes. A regression test fails before the fix.
- [ ] The test passes 20 full gate runs in a row, with its assertions and waits unchanged.

## Tasks

- [ ] Reproduce under load (for example the full server suite with parallel workers)
- [ ] Find the cause and fix it without weakening the test

## Notes

- Found during STORY-84 (PR #111) in the local gate. Retry once as a known-flake shape while this card is open.
