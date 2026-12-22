---
id: BUG-86
type: bug
title: macOS close set to Quit hides the window instead of quitting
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
created: 2026-12-21T22:30:00Z
history:
  - at: 2026-12-21T22:30:00Z
    field: status
    from: null
    to: New
    by: session:bug-47-84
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

- [ ] The cause is found and recorded in Notes. A regression test fails before the fix.
- [ ] On macOS, with the Close button set to Quit, closing the window quits Featra every time, including right after
      the setting changes.
- [ ] The spec passes 20 macOS runs in a row, with its assertions and waits unchanged.

## Tasks

- [ ] Find why the close hid the window, or why the app didn't quit after it closed
- [ ] Fix it without weakening the test

## Notes

- Evidence is in soak run 50884990369, artifact `soak-macos-traces`, folder
  `settings-STORY-20-Settings-a93c2-o-the-tray-close-hides-AC6-`: the test trace, the app trace `electron-85.zip`,
  `electron-85-logs/main.log` and the window screenshot.
- Found by BUG-47/BUG-84's developer while soaking PR #171; not fixed there (outside its scope). It passed in the other
  8 macOS full-suite soaks x3 on that branch.
