---
id: BUG-45
type: bug
title: Windows e2e Work list stays on Loading after setup, again
status: New
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-50-windows-server-silent
pr: 175
created: 2026-11-27T14:11:58Z
history:
  - at: 2026-11-27T14:11:58Z
    field: status
    from: null
    to: New
    by: session:bug-40
---

## Description

BUG-41 is back after BUG-44 closed it. In CI run 45968240720 (PR #93, commit d71203f, BUG-40), attempt 24, E2E
(Windows) job 140491756384 failed one test:

- `e2e/setup.spec.ts:109`: after Done, the Work list still read "Loading…" when the default 5 s wait ended, not "No
  cards yet."
- The page's socket frames in the app's trace, timed from the page's first request:
  - `project.setup` answered in 0.9 s (591 to 1,468 ms).
  - At Done, `project.setupStatus` and `work.watch` were sent together at 2,041 ms. `project.setupStatus` answered at
    7,113 ms (5.1 s) and `work.watch` at 9,178 ms (7.1 s), past the test's wait.
- After the failure, closing the app took about 52 s, so the test ran into its 60 s timeout, and no `main.log` was
  kept.

The page's socket opened at once, so this is not BUG-40. As in BUG-41, the server's first work on a just-created git
repository is the slow part on a Windows runner. The other 23 attempts of the run passed this test.

## Acceptance criteria

- [ ] The cause is found and recorded in Notes with timings: why the first `project.setupStatus` and `work.watch` of a
      just-set-up project can take over 5 s on a Windows runner, and why closing the app then takes about 52 s. A
      regression test fails before the fix.
- [x] `setup.spec.ts` passes 20 E2E (Windows) runs in a row, with its assertions unchanged.

## Tasks

- [ ] Time the server's calls after setup on a Windows runner
- [ ] Find what holds the app's close
- [ ] Fix the cause without weakening the test

## Notes

- Found by BUG-40. Kept files: the `e2e-windows-traces` artifact of run 45968240720 (attempt 24).
- See BUG-41 (the same failure, closed by BUG-44) and BUG-44's notes on the first scan.
- **Investigated 2026-12-22 (branch claude/bug-50-windows-server-silent), cause not proved, card stays open.** The
  failing run's artifacts have expired, so its timings can't be read. Its shape (answers held for over 5 s right after a
  launch) matches the event-loop blocks BUG-46 and BUG-56 fixed (SQLite journal files a scanner held, about 2 s per
  write), and no failed Windows job since Dec 6 has this shape. What is left is a pause of the whole machine as the app
  starts: in 7,465 Windows launches CI kept on Dec 21 to 22, the server logged 46 blocks of 1 to 4.3 s, all within 5 s
  of launch, and 31 of them came within 1 s of a block of Electron's main process in the same launch (server 4339 ms,
  app 4151 ms). In 8 of those 55 runs, Ubuntu and macOS servers logged none. Such a pause can still eat a test's
  first 5 s wait. The stall line now gives the CPU the process used in the late check's window and that window's start
  in UTC ("The server was blocked for 1200 ms (CPU 12 ms of it, from 10:00:00.250 UTC)"), and soak runs keep each
  launch's log, so the next failure says whether the process was working or waiting. See decisions.md, 2026-12-22.
- **Soak 51116675721 (2026-12-22, commit 69aab63a):** `inbox.spec.ts`, `proof-preview.spec.ts`, `setup.spec.ts` and
  `review-draft.spec.ts` on Windows, 20 runs each, 140 passed, 0 failed, assertions and waits unchanged. Its 160
  launch logs already carry the new detail: "The server was blocked for 1585 ms (CPU 16 ms of it, from 17:09:35.060
  UTC)", with the app blocked for 1129 ms (CPU 109 ms of it, from 17:09:34.527 UTC) in the same launch. The server
  was barely running while it was blocked, so its own work didn't hold it.
- **Soak 51127458841 (2026-12-22, commit acd2fb99, after main was merged in):** the same four specs on Windows, 20
  runs each, 140 passed, 0 failed, assertions and waits unchanged. In its 160 launch logs both processes stall over the
  same windows on almost no CPU: the server "blocked for 1999 ms (CPU 63 ms of it, from 17:57:12.022 UTC)" and the app
  "blocked for 1543 ms (CPU 0 ms of it, from 17:57:12.384 UTC)"; the server 1077 ms (CPU 0 ms) and the app 1020 ms at
  17:52:05. Neither spent most of those windows running.
- 2026-12-22: the user merged PR #175 with this card kept open until a failure caught with these diagnostics is read with the new stall line.
