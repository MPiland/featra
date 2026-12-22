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
branch: claude/bug-47-84-e2e-app-close
pr: 171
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
- [x] The spec passes 20 Ubuntu runs in a row, with its assertions and waits unchanged.

## Tasks

- [ ] Find what holds the close: the app's quit path, a child process or the e2e fixture's close
- [ ] Fix it without weakening the test

## Notes

- Evidence is in run 50848228594, artifact `e2e-ubuntu-traces`, folder `answer-from-chat-list-…`: the trace, `main.log`
  and the window screenshot. Retry once as a known-flake shape while this card is open.
- Second occurrence: CI run 50863425835 (PR #168), E2E (macOS), `mac.spec.ts:46`, test 50 of its worker: "Close
  context" open from 0.5 s until the 60 s timeout, then "Worker teardown timeout". `main.log` again ends at "Server:
  Page connected". So it is not Ubuntu-only nor one spec.
- **What the harness did (fixed; the app-side cause is not found).** Playwright's `ElectronApplication.close()`
  asks the app to quit and then waits,
  with no time limit, for its process to close (exit, and every holder of its stdout and stderr let go). The harness's
  close wrapper (`e2e/evidence.ts`) copied `main.log` before the close, so "records no quit" could not show the quit,
  and it dropped the app from `openApps` before the close, so nothing ever ended a hung app: the test held to its
  timeout and the worker's teardown after it. Now `e2e/app-close.ts` times every close: after 15 s it asks the app's
  main process what its event loop waits on (3 s), keeps its threads' stacks (macOS `sample`, Linux `/proc`) as
  `electron-<n>-stacks.txt`, lists its process group, ends the group (process tree on Windows), and fails with where it
  stuck. The log is copied after the close. A hang still fails, in 15 s instead of 60, and the next tests still run.
  This cuts off and diagnoses a hang; it doesn't stop one, so it isn't the fix the first criterion asks for. An app
  that has exited is never ended by its old pid: on Windows nothing is, and elsewhere its group only while `ps` still
  shows processes in it. An app stays in `openApps` until it has closed, so teardown joins a spec's hung close, even
  one whose app has exited.
- **App side: not found yet.** The first soak with the timed close caught one on macOS (soak 50870471645, full suite,
  `chat-log.spec.ts:44`, test 151): "its process was still running; its log ends with "…Server: Page connected"",
  with the Electron main and its helpers still in the group. So the app's `before-quit` never logged "Quitting": either
  `app.quit()` never ran in the main process, or the main process or its file writes were stuck. The main-process probe
  and the stacks were added after that (commit b42fd27e). Since then 8 macOS full-suite soaks x3 (2,559 tests:
  50879761264, 50879766914, 50884981327, 50884986188, 50884990369, 50891057108, 50891062722, 50891067060) and 2 Ubuntu
  (756 tests: 50884994896, 50884999675) had no close hang. The next hang's message and stacks will say which.
- **Regression tests** (`test/e2e-app-close.test.ts`, the harness's real code, Playwright and the OS faked). Against
  origin/main's `evidence.ts`, 5 of 6 failed: the three close tests "Error: Test timed out" (close never settles),
  teardown resolved silently where it must throw "The app didn't close within 15 s…". The review's tests failed
  before their fixes too: teardown resolved silently (`expected '' to match /^Error: The app didn't close…/`) while a
  spec's close was still hung, and the old ending called taskkill or the group kill on a gone app's pid.
- **Proof:** `answer-from-chat-list.spec.ts` passed 200 Ubuntu runs in a row on the branch (soak 50870458434) and on
  origin/main (50864733358); `mac.spec.ts` 100 macOS runs (50870463223). Assertions and waits are unchanged. Since
  main passed its 200 too, the ticked 20-runs criterion proves the change doesn't regress the spec, not that it fixes
  the hang.
- Soak 50884990369 (macOS, `settings.spec.ts:85`) failed otherwise: with the Close button set to Quit, a window close
  logged "Window hidden" and the app did not exit; its close at teardown quit at once. Not this bug; reported for its
  own card.- 2026-12-21: the user merged PR #171 with this card kept open until a failure shows the app-side cause.
