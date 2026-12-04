---
id: BUG-55
type: bug
title: E2E app trace misses its DOM snapshots now and then
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-55-trace-snapshots
pr: https://github.com/MPiland/featra/pull/117
created: 2026-12-03T23:59:14Z
history:
  - at: 2026-12-03T23:59:14Z
    field: status
    from: null
    to: In Progress
    by: session:bug-55
  - at: 2026-12-04T00:52:57Z
    field: status
    from: In Progress
    to: In Review
    by: session:bug-55
  - at: 2026-12-04T02:10:24Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-04T02:10:24Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

On PR #116 (head 6aeb332, which changed only two card files), CI run 47229406778 attempt 1, E2E (Ubuntu),
`apps/desktop/e2e/failure-evidence.spec.ts:15` "BUG-30: a test stopped while the app waits keeps a screenshot of its
window and its trace with DOM snapshots" failed at `expect(events).toContain('"type":"frame-snapshot"')`. The app's
trace held the context options, screencast frames and the waitForSelector, click and screenshot actions, but no DOM
snapshot. The commit before, 40970ff, passed every job. Every other job of the run passed.

## Acceptance criteria

- [x] The root cause is found and recorded in Notes, with its evidence.
- [x] A regression test fails before the fix (test: apps/desktop/test/e2e-launch.test.ts::an e2e launch's window and trace (BUG-55) > opens the app's window only once its trace has started, so the window's page gets the DOM-snapshot script, apps/desktop/test/e2e-launch.test.ts::the app's window hold (BUG-55) > opens the window when the test opens it after the app has held it, apps/desktop/test/e2e-launch.test.ts::the app's window hold (BUG-55) > opens the window at once when the test opened it before the app held it, apps/desktop/test/e2e-launch.test.ts::the app's window hold (BUG-55) > doesn't hold the window outside an e2e launch that asks for it)
- [x] The BUG-30 test passes 20 Ubuntu e2e runs in a row, with its assertions and waits unchanged (test: apps/desktop/e2e/failure-evidence.spec.ts::BUG-30: a test stopped while the app waits keeps a screenshot of its window and its trace with DOM snapshots)

## Tasks

- [x] Read the failed run's kept trace and Playwright 1.64.1's tracing code
- [x] Hold the window in an e2e launch until the app's trace has started
- [x] Soak the spec on Ubuntu

## Notes

### Root cause

A race between the harness starting the app's trace and the app opening its window, which Playwright loses silently.

- `launchExecutable` (`apps/desktop/e2e/app.ts`) called `traceUntilClosed` without waiting and went straight to
  `firstWindow()`. `electron.launch` returns as the app becomes ready, and the app opens its window a few tens of ms
  later, so the trace's start and the window's page start overlap.
- Playwright 1.64.1 (`playwright-core/lib/coreBundle.js`): `Snapshotter._initialize` adds the DOM-snapshot script
  (`frameSnapshotStreamer`) with `context.addInitScript`, which `CRBrowserContext.doAddInitScript` sends only to
  `context.pages()`, and evaluates it in the frames of `context.pages()`. A Chromium page joins `pages()` only after
  `FrameSession._initialize` has finished (`reportAsNew`). That initialisation copies `page.allInitScripts()` near its
  start and then lets the page run. A window whose page is between those two points when tracing starts gets neither,
  and its document never has the script.
- Each snapshot then fails inside `_captureFrameSnapshot` (`window[streamer].captureSnapshot` is undefined), which
  Playwright catches and logs only to its debug log. The trace keeps the actions and the screencast, with no
  `frame-snapshot`. Nothing later fixes it: the page never navigates again.

### Evidence

- The run's `e2e-ubuntu-traces` artifact kept `electron-39.zip`. In its `trace.trace` the context options are at
  monotonic 157,496 ms and the window's `page` event at 157,554 ms: the page joined the context 58 ms after the trace
  began starting, while the snapshotter was being set up. The banner wait ends at 157,767 ms and the click starts at
  157,770 ms, more than 200 ms after the page joined, and neither has a snapshot. A page that had the script would have
  had them, so the page's document never got it (not a capture that came too early).
- 40970ff passed with the same code: the race depends on how the runner schedules the app's startup.

### Fix

- The app holds its window in an e2e launch that asks for it (`FEATRA_E2E_HOLD_WINDOW=1`, `windowHold` in
  `apps/desktop/src/test-hooks.ts`, awaited in `main.ts` before the window opens). The harness waits for the trace to
  start (`traceUntilClosed` now settles then), then opens the window (`openHeldWindow`, run in main). Either side may
  come first. Only after that does the window's page start, so Playwright gives it the script.
- The BUG-30 test is unchanged; it still requires the DOM snapshots.

### Failing first

`apps/desktop/test/e2e-launch.test.ts` fakes Playwright's Electron app (the platform) and runs the real `launch` with
the app's real `windowHold`. Before the harness fix it failed with
`expected [ 'trace starting', 'window opened' ] to deeply equal [ 'trace starting', 'trace started', 'window opened' ]`:
the window opened while the trace was still starting.

Review follow-up: the fake app now opens its window by itself once the real `windowHold` settles, as the real app
does; `firstWindow()` only waits for it. So the test also proves the hold is needed. With `FEATRA_E2E_HOLD_WINDOW: "1"`
removed from `launchExecutable`'s env in `app.ts` (reverted afterwards) it failed with
`expected [ 'window opened', …(2) ] to deeply equal [ 'trace starting', …(2) ]`
(received `["window opened", "trace starting", "trace started"]`). With the hold kept but `traceUntilClosed` not
waiting for the trace to start (reverted afterwards) it failed too: the window opened before "trace started".
`main.ts`'s `await windowHeld` isn't covered by a unit test: `main.ts` runs on import and wires 20-odd project modules,
so testing it would mean faking the project's own logic. The e2e runs cover it.

### Soak and CI

- Soak run 47235844323 (`soak.yml`, Ubuntu, `failure-evidence.spec.ts`, `--repeat-each 100`): 200 of 200 passed, so
  the BUG-30 test passed 100 runs in a row, each with a fresh launch.
- PR CI run 47235847037: every job passed. In attempt 1, E2E (Windows) failed once in `merge-story.spec.ts` (the
  draft chat's answer missed 5 s; `main.log` ends at "Server: Page connected"). That is the server-goes-silent shape of
  BUG-50, fixed by BUG-46 on PR #116, which this branch's base doesn't have yet. It isn't related to this change, and
  the rerun (attempt 2) passed.
- Review follow-up, PR CI run 47242980483 (head bdd4fd9, a test-only change): every job passed on attempt 4. Attempts
  1-3 each failed one different E2E (Windows) test (`start-feature`, `proof-capture`, `auto-merge-fails`), each a UI or
  git wait on the server missing 5 s, with `main.log` ending at "Server: Page connected". That is the same BUG-50 shape,
  which also fails this base's Windows e2e without this change (runs 47154983980 and 47140713533), and BUG-46 on
  PR #116 fixes it.

### After acceptance: `app.process()` after the app has exited

CI run 47249597926 (the acceptance commit, card only) failed on E2E (Ubuntu) in `settings.spec.ts:84` and
`tray.spec.ts:122` with `TypeError: Cannot read properties of undefined (reading '_object')` at `app.process()` in
`closeLeftRunning` (`evidence.ts`). Both tests quit the app and wait for its process to exit.

- Cause, from Playwright v1.64.1's source: in process, `ElectronApplication.process()` is
  `toImpl(this).process()`, and `toImpl` reads `_dispatcherByGuid.get(guid)!._object` (`src/inprocess.ts`). When the
  process exits, the app's dispatcher queues `close` to the client and disposes itself at once
  (`src/server/dispatchers/electronDispatcher.ts`). Messages reach the client on a later `setImmediate`. So for a turn of
  the event loop the app is gone on the server, but its `close` event, which takes it out of `openApps`, hasn't run.
  A fixture teardown in that gap calls `app.process()` and throws.
- The window hold isn't the cause. It only acts before the window opens, and the teardown code (`openApps`, the
  `close` listener, `closeLeftRunning`) is the same as before BUG-55. The race was there already; the gap is one
  event-loop turn, so it seldom shows.
- Fix: `traceUntilClosed` takes the app's process at launch, while Playwright still has the app, and keeps it in
  `openApps`. `closeLeftRunning` checks that process and never calls `app.process()` late.
- Failing first: `apps/desktop/test/e2e-evidence-close.test.ts` fakes Playwright's app the same way (its `process()`
  throws once the process has exited, and `close` comes a turn later) and runs the real `traceUntilClosed` and
  `closeLeftRunning`. Before the fix it failed with `promise rejected "TypeError: Cannot read properties of unde…"
  instead of resolving`, caused by `TypeError: Cannot read properties of undefined (reading '_object')` at
  `closeLeftRunning e2e/evidence.ts:155`. A second test checks a running app is still closed.
- E2E (Windows) in the same run failed at `proof-setup.ts:50` (no "Saved" after 5 s); `main.log` ends at "Server: Page
  connected". That is the BUG-50 shape again, not related.
- PR CI run 47255570628 (head e1a7032, the fix): every job passed on the first attempt.
