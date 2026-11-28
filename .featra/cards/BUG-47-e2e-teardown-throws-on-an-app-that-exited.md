---
id: BUG-47
type: bug
title: E2E teardown throws on an app that exited on its own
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
created: 2026-11-28T16:55:00Z
history:
  - at: 2026-11-28T16:55:00Z
    field: status
    from: null
    to: New
    by: session:story-76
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

- [ ] Teardown skips an app that has already exited, whether or not Playwright has disposed it, and still saves the
      evidence of one left running

## Tasks

- [ ] Break down when picked up

## Notes

Found by STORY-76's developer; not fixed there (outside its scope).
