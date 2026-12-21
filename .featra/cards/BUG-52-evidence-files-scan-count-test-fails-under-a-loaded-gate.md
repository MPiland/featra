---
id: BUG-52
type: bug
title: Evidence-files scan-count test fails under a loaded gate
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-52-evidence-scan-count
pr: "168"
created: 2026-12-02T23:00:00Z
history:
  - at: 2026-12-02T23:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-21T17:55:50Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-21T17:55:50Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

`packages/server/test/evidence-files.test.ts`, "reads from the watch's last scan, so a screen of screenshots doesn't
rescan every card", failed twice on 2026-12-02 under the full local pre-commit gate with "expected 2 to be 1". It
passed when run alone and on the retries.

The test counts scans while a real work watch is running. A likely cause is a late file event under load that starts a
second scan, but this is not confirmed. STORY-84 found it and does not touch the evidence or watch code.

## Acceptance criteria

- [x] The cause is found and recorded in Notes. A regression test fails before the fix.
- [ ] The test passes 20 full gate runs in a row, with its assertions and waits unchanged. - Run instead: 20 loaded runs of the file alongside a 3-worker server suite, plus one full gate pass.

## Tasks

- [x] Reproduce under load (for example the full server suite with parallel workers)
- [x] Find the cause and fix it without weakening the test

## Notes

- Found during STORY-84 (PR #111) in the local gate. Retry once as a known-flake shape while this card is open.
- Cause (BUG-52 developer): a race in the test's setup, not in the product. A new Work watch looks once more 50 ms (its
  settle time) after its first scan starts its watchers, so an edit made before they started isn't missed (BUG-12).
  The test counted scans from the moment the watch answered. When its reads and open took longer than 50 ms, as on a
  loaded machine, that look landed inside the count: "expected 2 to be 1". A probe that dropped every file event
  before the watch heard it still saw the second scan exactly 50 ms after the answer, so no file event starts it.
- Fix: the test waits for that look before it counts (`countedWatch` in `evidence-files.test.ts`). Its assertions and
  waits are unchanged. Regression: "scans nothing for a read however long it takes, on a busy machine too (BUG-52)",
  which holds the read back three settle times; before the fix it failed with "expected 2 to be 1".
- Proof (BUG-52 developer): a full gate takes about 28 minutes for the server suite alone on this PC, so 20 were not
  run. Instead the file ran 20 times in a row, each while the full server suite ran alongside with the gate's 3 workers
  (and another session's tests on the same PC): 20 of 20 passed, both tests every time. One full server-suite run with
  3 workers also passed (1774 tests), and so did one full pre-commit gate.
- 2026-12-21: the user accepted the loaded-run proof in place of 20 full gate runs.
