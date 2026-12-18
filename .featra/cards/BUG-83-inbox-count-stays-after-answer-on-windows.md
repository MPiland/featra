---
id: BUG-83
type: bug
title: Inbox count can stay after the approval is answered on Windows
status: In Review
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-83-inbox-count
pr: null
created: 2026-12-17T16:40:00Z
history:
  - at: 2026-12-17T16:40:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-18T12:00:00Z
    field: status
    from: New
    to: In Review
    by: developer
---

## Description

The end-to-end journey `inbox.spec.ts:20` failed once on Windows CI (run 50099488883, job E2E (Windows), on BUG-82's
PR at 8591af6e, which changed only server tests). At `apps/desktop/e2e/inbox.spec.ts:48` the test expects the Inbox
entry to read "Inbox" after the approval is answered, but after 5 s it still read "Inbox1, 1 waiting". Every other
journey passed.

## Acceptance criteria

- [x] The kept logs of that run (`e2e-windows-logs` and the window screenshot) are read, and the card names the cause:
      the answer never reached the server, the server was slow to clear the item, or the count was not sent again.
- [ ] If Featra is at fault, a regression test that fails first proves the fix. If only the test is at fault, it waits
      on what the user sees, not on a longer timeout.
- [x] No wait is raised.

## Tasks

- [x] Read the run's `main.log`, error context, Playwright traces and job log.
- [x] Log a stall of the desktop app's main process, and a slow badge or tray icon call, in `main.log`.

## Notes

- Not seen before. The new run on BUG-82's next commit counts as its one rerun.
- **None of the three causes the card names.** Line 48 comes before the approval is answered: it is the check that
  the notification fired before the 3 s Inbox wait, so the count was not there yet. The answer step (line 58) never ran.
  The count was right: the item had waited 3 s and was in the Inbox. What was late was the notification.
- **Evidence (times from the test trace, mapped to `main.log`'s clock through the launch):**
  - Enter sent the message at 16:25:24.755. The first read of the shown notifications, 8 ms later, was empty.
  - The second read, through Electron's main process, started at 16:25:24.87 and took 3,995 ms. It came back empty.
    The page's screencast has no frame from 16:25:24.791 to 16:25:28.896 either. Both go through the main process.
  - The next read, at 16:25:28.92, had the notification. So the main process took the page's "a request arrived"
    message about 4.1 s late, after the 3 s Inbox wait had passed.
  - Line 48 first read the entry at 16:25:28.93 as "Inbox1, 1 waiting", and kept reading that for 5 s.
  - The server was not held: its stall check (every 250 ms, logs at 500 ms late) logged nothing, and the item reached
    the Inbox on time. `main.log` has nothing after "Server: Page connected". The tests run one at a time (`workers:
    1`), and the runner was busy then: the test before (`hold-story`) logged "The server was blocked for 1430 ms", and
    the one after next (`knowledge-inbox`) "The server was blocked for 2124 ms".
- **Cause: the desktop app's main process stopped for about 4 s just as the request arrived.** The test is right: the
  user would have seen the count before the notification. What held the main process can't be read from this run: it
  logs no timings. At that moment main gets two things: the page's request, which in an e2e run only records the
  notification, and the server's waiting count, which sets the Windows taskbar overlay (`setOverlayIcon`, its first
  call in this app run) and the tray icon and tooltip (`Tray.setImage`, `setToolTip`). Those are synchronous calls into
  Windows' shell on main's one thread, and the only calls there that can block. They are the likely cause, not a proven
  one.
- **Done: `main.log` now says what held it the next time.** The app's main process logs "The app was blocked for N
  ms" as the server does (stopped at quit, so "Quitting" stays the last line), and "Setting the badge took N ms" or
  "Setting the tray icon took N ms" when either OS call takes 1 s or more. Tests: `badge.test.ts`,
  `tray-badge.test.ts` and `slow-log.test.ts` (fail-first in decisions.md).
- **Left open (criterion 2):** no product change was made to the notification or the badge, because the blocking call
  is not proven. If the next failure logs a slow badge or tray call, the fix is to keep those calls from holding the
  notification. The journey's assertion and waits are unchanged.
