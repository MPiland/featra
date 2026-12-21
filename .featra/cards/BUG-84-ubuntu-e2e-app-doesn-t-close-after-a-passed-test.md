---
id: BUG-84
type: bug
title: Ubuntu e2e app doesn't close after a passed test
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
created: 2026-12-21T17:00:00Z
history:
  - at: 2026-12-21T17:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

On PR #165's CI (run 50848228594, E2E (Ubuntu), 2026-12-21), `apps/desktop/e2e/answer-from-chat-list.spec.ts:44` failed
with "Test timeout of 60000ms exceeded", followed by "Worker teardown timeout of 60000ms exceeded". PR #165 changes only
the startup-proxy specs.

The trace shows that every step of the test passed by 4.8 s. "Close context" (closing the Electron app) started at 4.86 s
and was still open when the timeout hit at 60 s. The app's `main.log` ends at "Server: Page connected" and records no
quit. The cause is not known: something keeps the app from exiting, or the close never reaches it.

## Acceptance criteria

- [ ] The cause is found and recorded in Notes. A regression test fails before the fix.
- [ ] The spec passes 20 Ubuntu runs in a row, with its assertions and waits unchanged.

## Tasks

- [ ] Find what holds the close: the app's quit path, a child process or the e2e fixture's close
- [ ] Fix it without weakening the test

## Notes

- Evidence is in run 50848228594, artifact `e2e-ubuntu-traces`, folder `answer-from-chat-list-…`: the trace, `main.log`
  and the window screenshot. Retry once as a known-flake shape while this card is open.
