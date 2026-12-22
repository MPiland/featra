---
id: BUG-86
type: bug
title: macOS close set to Quit hides the window instead of quitting
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-86-macos-close-quit
pr: "172"
created: 2026-12-21T22:30:00Z
history:
  - at: 2026-12-21T22:30:00Z
    field: status
    from: null
    to: New
    by: session:bug-47-84
  - at: 2026-12-22T15:30:07Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-22T15:30:07Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

This may be a product bug that users would notice. With Settings > General > Close button set to Quit, closing the
window on macOS hid it, and Featra kept running instead of quitting.

It failed once, in soak run 50884990369 (macOS, full suite x3, branch `claude/bug-47-84-e2e-app-close`). The test was
`apps/desktop/e2e/settings.spec.ts:85`, "the Close button setting applies at once: Quit removes the tray and close
quits; back to the tray, close hides (AC6)", test 82 of its worker. It failed with "Test timeout of 60000ms exceeded",
"in no step": it was waiting in `exited(app)` after the last `closeFromOs(app)`.

The app's `main.log` shows the setting applied 9 ms before the close, but the close still hid the window:

```
19:58:10.634Z Close button: keep running
19:58:10.663Z Window hidden
19:58:10.692Z Window shown
19:58:10.719Z Close button: quit
19:58:10.728Z Window hidden
19:59:09.911Z Quitting
```

The app did not exit after the close. It quit only when the test's teardown closed it ("Quitting" at 19:59:09, a close of
about 0.2 s), so nothing was stuck in the quit itself. On macOS `trayExists` is always false, so the spec's
`expect.poll(() => trayExists(app)).toBe(false)` does not wait for the setting to apply before it closes the window.
But the log says the setting had applied ("Close button: quit") before the close. The cause is not known. It may be
that the window's close handler read a stale Close button setting, or a hide that macOS reported for a window that
closed for real, with something else then keeping the app from quitting.

## Acceptance criteria

- [x] The cause is found and recorded in Notes. A regression test fails before the fix.
- [x] On macOS, with the Close button set to Quit, closing the window quits Featra every time, including right after the setting changes.
- [ ] The spec passes 20 macOS runs in a row, with its assertions and waits unchanged.

## Tasks

- [x] Find why the close hid the window, or why the app didn't quit after it closed
- [x] Fix it without weakening the test

## Notes

- Evidence is in soak run 50884990369, artifact `soak-macos-traces`, folder
  `settings-STORY-20-Settings-a93c2-o-the-tray-close-hides-AC6-`: the test trace, the app trace `electron-85.zip`,
  `electron-85-logs/main.log` and the window screenshot.
- Found by BUG-47/BUG-84's developer while soaking PR #171; not fixed there (outside its scope). It passed in the other
  8 macOS full-suite soaks x3 on that branch.
- Cause: main applies a Close button change only once `settings.json` is saved, so a close during the save read the
  old choice and hid the window. The test closed about 4 ms after checking Quit (on macOS the `trayExists` poll doesn't
  wait); mapped onto `main.log`, the close ran at about 19:58:10.717, the save landed at 10.719 ("Close button: quit"),
  and macOS reported the hide at 10.728. A slow save (busy disk, or on Windows a held file) does the same for a user.
- Fix: a close while app settings are being saved is held until the save settles, then follows what it left
  (`holdCloseUntil` in `lifecycle.ts`, called from the new `settings-ipc.ts`). The spec also waits for the file to say
  Quit before closing, as it already did for the tray choice; its assertions and existing waits are unchanged.
- Fail-first: `apps/desktop/test/close-while-saving.test.ts` failed 5 of 6 before the fix (Quit then close hid the
  window on darwin, win32 and linux), and passes after.
- Proof: macOS soak of `settings.spec.ts` x30, run 50959802462: 150 passed, none failed or flaky. The third
  criterion stays open for the user: the spec's assertions and existing waits are unchanged, but it has one added wait
  (the file says Quit before the close).
- The soak proves the spec with its added wait (the file says Quit before the close: the page's save has reached main);
  the unit tests prove the hold itself (`close-while-saving.test.ts`, `lifecycle.test.ts`).
- 2026-12-22: the user accepted the one added wait in settings.spec.ts as meeting the third criterion.
