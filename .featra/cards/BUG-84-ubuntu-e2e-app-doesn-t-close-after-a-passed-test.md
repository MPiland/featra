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
branch: claude/bug-84-app-quit-hang
pr: 173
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
  own card.
- 2026-12-21: the user merged PR #171 with this card kept open until a failure shows the app-side cause.
- **Third hang, first with the probe** (CI run 50947865068, E2E (macOS), `start-story.spec.ts:16`, test 94): "Close
  context" 4.26 s to 34.51 s, `main.log` ends at "Server: Page connected", no "Quitting". The probe failed in 3 ms
  because Playwright's close had already dropped its connection to the main process: it evaluates `app.quit()`, then
  closes that connection, then waits for the exit (Electron's stderr has Node's "Debugger ending on ws://…"). So that
  probe could never answer in a hang. No stacks: `sample` ran into its 15 s limit (the close ended 15.2 s after the
  probe) and the error was swallowed.
- **What it suggests, not proven:** the server (a running one is listed as "Electron" with no `--type`) had exited,
  and a zombie, 9284, stayed in the group. The server exits when main's `before-quit` closes its IPC channel, and Node
  reaps it on main's event loop, which also writes the log. So `before-quit` likely ran and main's event loop then
  stopped. The zombie's parent wasn't recorded, so this is not the cause yet.
- **Not BUG-86's cause:** there main's loop kept running ("Window hidden" after the close) and its quit at teardown
  took 0.2 s. Separate code paths (BUG-86: `lifecycle.ts`, `ipc.ts`, settings; this: main's quit handlers).
- **Next hang names more** (branch `claude/bug-84-app-quit-hang`): the app keeps its quit steps in memory
  (`src/quit-path.ts`: `before-quit`, window close and closed, `will-quit`, each flush the exit waits on, `exit`); the
  harness asks the main process for them, and what its loop waits on, through its Node inspector on its own
  connection (`e2e/inspector-probe.ts`), so "didn't answer within 3 s" means main's thread isn't running JavaScript.
  The message also says why the stacks are missing and gives each process's state and parent (`ps`), so a zombie
  shows with its parent.
- **Soak with the new diagnostics, no hang:** full e2e suite x3 on PR #173's branch, macOS 50960305086, 50960309065,
  50960313766 and Ubuntu 50960317408, 50960321134, all passed; PR CI 50960507273 green on all three OSes. Cause still
  unknown; the next hang will name how far the quit got.
- **After review:** `before-quit` notes the quit's start first, then each of its calls as it returns
  (`src/quit-handlers.ts`), so a quit stuck inside one names it. To check with the next `sample`: main has no
  `uncaughtException` handler, so a throw in a quit handler would show Electron's modal error box and hold the main
  thread with no "Quitting" line, which would fit run 50947865068 (not shown). The inspector path is proved against real Electron
  (`failure-evidence.spec.ts`).
- 2026-12-22: the user merged PR #173 with this card kept open until a hang caught with these diagnostics shows the cause.
- **Fourth hang, first on Windows and first with the inspector probe** (CI run 51227903684 attempt 1, job 158233796356,
  PR #180, `uat-failure.spec.ts:27`, app 108): every step had passed. "Close context" ran from 02:37:20.4 until the app was
  ended. `main.log` has no "Quitting"; its last line is from 02:37:14.187, 6 s before the close. The inspector got no
  answer in 3 s, so main's thread wasn't running JavaScript, and no quit step or Windows stack was read. The cause is
  still not known.
- **Fifth hang, second on Windows** (CI run 53048129358 attempt 1, job 164263643191, PR #212, cards only, so main's code
  at 6e75b0ec, `discard-locked-story.spec.ts:18`, app 40): "The app didn't close within 15 s". The main process didn't
  answer the inspector within 3 s, so its thread wasn't running JavaScript. `main.log` ends at 2026-12-31T22:29:04.902Z
  with "Server: Page connected", with no "Quitting", and there are no stacks on Windows. The cause is still not known.
- Not likely related to BUG-153: that was the server waiting as it closes, which doesn't block the main process.
