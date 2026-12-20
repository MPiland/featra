---
id: BUG-83
type: bug
title: On Windows, the notification can come after the Inbox wait
status: New
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-83-inbox-count
pr: "160"
created: 2026-12-17T16:40:00Z
history:
  - at: 2026-12-17T16:40:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-18T17:11:10Z
    field: status
    from: New
    to: In Review
    by: developer
  - at: 2026-12-20T16:27:23Z
    field: status
    from: In Review
    to: New
    by: user
---

## Description

The end-to-end journey `inbox.spec.ts:20` failed once on Windows CI (run 50099488883, job E2E (Windows), on BUG-82's
PR at 8591af6e, which changed only server tests). `apps/desktop/e2e/inbox.spec.ts:48` runs before the approval is
answered: once the notification has fired, it checks the Inbox entry still reads "Inbox", so the notification came
before the 3 s Inbox wait. The notification came late, after the wait, and for 5 s the entry read "Inbox1, 1
waiting". Every other journey passed.

## Acceptance criteria

- [x] The kept logs of that run (`e2e-windows-logs` and the window screenshot) are read, and the card names the cause: the answer never reached the server, the server was slow to clear the item, the count was not sent again, or the notification was late (main process stalled).
- [ ] If Featra is at fault, a regression test that fails first proves the fix. If only the test is at fault, it waits on what the user sees, not on a longer timeout.
- [x] No wait is raised.

## Tasks

- [x] Read the run's `main.log`, error context, Playwright traces and job log.
- [x] Log a stall of the desktop app's main process, and a slow badge or tray icon call, in `main.log`.

## Notes

- Not seen before. The new run on BUG-82's next commit counts as its one rerun.
- **Not the answer or the count: the notification was late.** Line 48 comes before the approval is answered: it is
  the check that the notification fired before the 3 s Inbox wait, so the count was not there yet. The answer step
  (line 58) never ran. The count was right: the item had waited 3 s and was in the Inbox.
- **Evidence (times from the test trace, mapped to `main.log`'s clock through the launch):**
  - Enter sent the message at 16:25:24.755. The first read of the shown notifications, 8 ms later, was empty.
  - The second read, through Electron's main process, started at 16:25:24.87 and took 3,995 ms. It came back empty.
    The page's screencast has no frame from 16:25:24.791 to 16:25:28.896 either. Both go through the main process.
  - The next read, at about 16:25:29.12–29.13 (after the poll's ~256 ms gap), had the notification. So the main
    process took the page's "a request arrived" message about 4.1–4.4 s late, after the 3 s Inbox wait had passed.
  - Line 48 first read the entry about 10 ms later as "Inbox1, 1 waiting", and kept reading that for 5 s.
  - The server was not held: its stall check (every 250 ms, logs at 500 ms late) logged nothing, and the item reached
    the Inbox on time. `main.log` has nothing after "Server: Page connected". The tests run one at a time (`workers:
    1`), and the runner was busy then: the test before (`hold-story`) logged "The server was blocked for 1430 ms", and
    the one after next (`knowledge-inbox`) "The server was blocked for 2124 ms".
- **Cause: the desktop app's main process stopped for about 4 s just as the request arrived.** The test is right: at
  this very short Inbox wait (3 s; the default is 10 min) the user would have seen the count before the notification.
  What held the main process can't be read from this run: it logs no timings. At that moment main gets two things: the
  page's request, which in an e2e run only records the notification, and the server's waiting count, which sets the
  Windows taskbar overlay (`setOverlayIcon`, its first call in this app run) and the tray icon and tooltip
  (`Tray.setImage`, `setToolTip`). Those are the only Featra calls on main at that moment that go into the Windows
  shell. The review noted that 3,995 ms is close to a 4 s `SendMessageTimeout`-style shell call (`Shell_NotifyIcon`,
  the tray). They are the likely cause, not a proven one.
- **Done: `main.log` now says what held it the next time.** The app's main process logs "The app was blocked for N
  ms" as the server does, and names a slow OS call when it takes 1 s or more: "Setting the badge", "Drawing the tray
  icon's dot", "Setting the tray icon" or "Setting the tray tooltip took N ms". The stall check skips the one check
  after the computer wakes from sleep, and stops before a restart's log line and at quit, so "Quitting" stays the last
  line. Tests: `badge.test.ts`, `tray-badge.test.ts`, `slow-log.test.ts` and `troubleshoot.test.ts` (fail-first in
  decisions.md).
- **Left open (criterion 2):** no product change was made to the notification or the badge, because the blocking call
  is not proven. If a slow badge or tray call is logged, the fix is to keep those calls from holding the notification.
  The journey's assertion and waits are unchanged.
- **Repeat run: no repro.** Soak run 50358358865 (Windows, at 21db653c plus a throwaway change that kept every launch's
  log; never a PR, branch deleted) ran `inbox`, `knowledge-inbox`, `taskbar-badge` and `tray` 25 times each: 300
  passed, 0 failed, 175 launch logs. None has "The app was blocked for" or a slow badge or tray line. The only slow lines
  are the server's (`knowledge.approve` 1.8–2.9 s, `draft.approve`, `feature.start`, a card commit), as before. So no
  call is named and no fix is made; criterion 2 stays open until a run logs one.
