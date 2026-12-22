---
id: BUG-47
type: bug
title: E2E teardown throws on an app that exited on its own
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-47-84-e2e-app-close
pr: "171"
created: 2026-11-28T16:55:00Z
history:
  - at: 2026-11-28T16:55:00Z
    field: status
    from: null
    to: New
    by: session:story-76
  - at: 2026-12-22T01:46:53Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-22T01:46:53Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

E2E (Ubuntu) on PR #97 (run 46166189247, job 141044128905) failed `tray.spec.ts:122` "File > Exit exits for real,
even when close goes to the tray" after the test itself passed: the fixture's teardown threw
`TypeError: Cannot read properties of undefined (reading '_object')` at `apps/desktop/e2e/evidence.ts:148`.

Root cause: `closeLeftRunning` calls `app.process()` on every app still in `openApps`. The test's File > Exit ends the
app on its own; when Playwright has already disposed that `ElectronApplication`'s channel, `process()` throws instead
of returning the exited process, so the `exitCode` check that would skip it never runs. It is a race with Playwright's
cleanup, so it shows only now and then (macOS and Windows passed the same run).

Fix: treat a `process()` that throws as an app already gone (skip it), or drop an app from `openApps` on its `close`
event. A regression test: a unit test of `closeLeftRunning` with an app whose `process()` throws, failing first.

## Acceptance criteria

- [x] Teardown skips an app that has already exited, whether or not Playwright has disposed it, and still saves the evidence of one left running

## Tasks

- [x] Find which commit fixed it and check the failed runs predate it
- [x] Add a regression test that fails on the code before the fix

## Notes

Found by STORY-76's developer; not fixed there (outside its scope).

- **Fixed by BUG-55** (commit e1a70326, 2026-12-03): `traceUntilClosed` takes the app's process at launch and
  `closeLeftRunning` checks its `exitCode`/`signalCode`, never calling `app.process()` late. The same `_object`
  TypeError shows in CI runs 44336799025, 44338894157 (Nov 18), 44629786624 (Nov 19), 46166189247 (Nov 28, this card)
  and 47249597926 (Dec 4, BUG-55's branch before the fix); none of those heads contain e1a70326, and no CI log since
  has it.
- **Regression test added here:** `test/e2e-app-close.test.ts` "skips an app that exited on its own, and still saves the
  evidence of one left running (BUG-47)", with Playwright's `process()` throwing once the app exited. Against
  `evidence.ts` before e1a70326 it fails: "promise rejected "TypeError: Cannot read properties of unde…" instead of
  resolving", caused by "Cannot read properties of undefined (reading '_object') ❯ closeLeftRunning".
