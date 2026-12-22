---
id: BUG-50
type: bug
title: Windows e2e server goes silent mid-test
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
created: 2026-11-30T13:52:30Z
history:
  - at: 2026-11-30T13:52:30Z
    field: status
    from: null
    to: New
    by: session:story-40
---

## Description

On E2E (Windows), the local server sometimes stops sending anything to the page for longer than the test waits, while
the page's socket stays open. Nothing reaches the page, no request is pending on git, and nothing is logged. Both
failures of CI run 46426081400 (PR #99, STORY-40) have this shape. The traces are from the `e2e-windows-traces`
artifacts. Times are from the page's socket frames.

- Rerun, job 141887723577: `inbox.spec.ts:50`. The Inbox button never showed a count of 1.
  - The fake agent asked for approval of a Bash call. The server sent `chat.event` approval, `inbox.asked` (`since`
    13:42:08.646Z) and `needs.list` (waiting 1) at 08.653.
  - The page's `inbox.watch` with `waitMs` 3000 had been answered at 08.278, so the server owed an `inbox.list` at
    about 11.65.
  - The last frame of any kind was a `chat.list` push at 08.769. No other frame came before the test gave up at 23.9.
    The socket stayed open (no reconnect), and `main.log` has no server line after "Page connected".
  - The project has no git (`setupStatus` answered `no-git`), so no git work was running.
- First attempt: `proof-preview.spec.ts:15`. The Proof region never showed.
  - "Server: Page connected" was logged at 13:19:06.722, 5.2 s after main gave the page the address (01.519).
  - The page sent 9 requests at 06.730. Within 80 ms the server answered only 3 of them (`inbox.watch`,
    `inbox.asked`, `needs.watch`), then `project.setupStatus` at 06.811.
  - `work.watch`, `chat.list`, both `checks.load` and `proof.load` were not answered within the test's 5 s.

On the same commit, `inbox.spec.ts` passed in the first attempt and in run 46375781354. In the rerun's job, the other
tests that rely on the same Inbox timer passed: `projects-need-you`, `request-action` and `taskbar-badge`. None of
STORY-40's changes run on this path. The request was a Bash approval, not AskUserQuestion. Browser tools were off,
and no `browserOn` or `browserOff` was sent. The project-switches store was read once (`chat.browserTools`,
answered at 08.391), before the approval.

This is like BUG-46 (answers that wait behind slow git work), but here there is no git work to wait behind. The whole
server process looks stalled, or its timers and socket writes don't run.

## Acceptance criteria

- [ ] The cause is found and recorded in Notes with timings: what the server process is doing while it sends nothing
      (a blocked event loop, a paused process, or writes held up). A regression test fails before the fix.
- [x] `inbox.spec.ts` and `proof-preview.spec.ts` pass 20 E2E (Windows) runs in a row, with their assertions and waits
      unchanged.

## Tasks

- [x] Log the server's event-loop delay on Windows CI and keep it with the failure evidence
- [ ] Find the cause and fix it without weakening the tests

## Notes

- Found by STORY-40 (PR #99). Kept files: the `e2e-windows-traces` artifacts of run 46426081400 (attempts 1 and 2).
- See BUG-45 and BUG-46 (Windows server answers that come late).
- BUG-46 (2026-12-03): its freeze matches these traces. The server's event loop was blocked about 2 s at a time by
  synchronous writes to the SQLite card index, so every answer waited, and a run of them reads as a silent server. The
  fix is in PR #116. Check this bug again once #116 merges; it stays open until then.
- **Investigated 2026-12-22 (branch claude/bug-50-windows-server-silent), cause not proved, card stays open.** The
  failing run's artifacts have expired, so its timings can't be read. Its shape (answers held for over 5 s right after
  a launch) matches the event-loop blocks BUG-46 and BUG-56 fixed (SQLite journal files a scanner held, about 2 s per
  write), and no failed Windows job since Dec 6 has this shape. What is left is a pause of the whole machine as the app
  starts: in 7,465 Windows launches CI kept on Dec 21 to 22, the server logged 46 blocks of 1 to 4.3 s, all within
  5 s of launch, and 31 of them came within 1 s of a block of Electron's main process in the same launch (server
  4339 ms, app 4151 ms). Ubuntu and macOS servers logged none in the same runs. Such a pause can still eat a test's
  first 5 s wait. The stall line now gives the CPU the process used and the stall's start in UTC ("The server was
  blocked for 1200 ms (CPU 12 ms of it, from 10:00:00.250 UTC)"), and soak runs keep each launch's log, so the next
  failure says whether the process was working or waiting. See decisions.md, 2026-12-22.
- **Soak 51116675721 (2026-12-22, commit 69aab63a):** `inbox.spec.ts`, `proof-preview.spec.ts`, `setup.spec.ts` and
  `review-draft.spec.ts` on Windows, 20 runs each, 140 passed, 0 failed, assertions and waits unchanged. Its 160
  launch logs already carry the new detail: "The server was blocked for 1585 ms (CPU 16 ms of it, from 17:09:35.060
  UTC)", with the app blocked for 1129 ms (CPU 109 ms of it, from 17:09:34.527 UTC) in the same launch. The server
  was barely running while it was blocked, so its own work didn't hold it.
