---
id: BUG-51
type: bug
title: Windows e2e review-draft's first Dev Lead chat misses 5 s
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
created: 2026-12-02T14:22:53Z
history:
  - at: 2026-12-02T14:22:53Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

On E2E (Windows), `review-draft.spec.ts:29` sometimes fails: right after launch, the user picks Dev Lead in the
New chat dialog and the "Dev Lead" chat region is not visible within the default 5 s. The same spec's line 36 (the
draft's card pane, BUG-43) is already a known Windows flake.

- Run 46825915647 (PR #109, STORY-86), attempt 1, job 143270820477: `review-draft.spec.ts:29`, region "Dev Lead"
  not found in 5000 ms.
- Attempt 2, job 143276322299: `review-draft.spec.ts:36`, "FEAT-2 card" pane not found in 5000 ms.
- Attempt 3 passed. Ubuntu and macOS passed in attempt 1. STORY-86 does not touch the New chat or draft paths.

This is the first chat opened after launch, like the first-answer waits BUG-44 fixed and the late page socket BUG-40
fixed. It may be a cause left over from those, or a new one.

## Acceptance criteria

- [ ] The cause is found and recorded in Notes with timings from the kept traces. A regression test fails before the
      fix.
- [x] `review-draft.spec.ts` passes 20 E2E (Windows) runs in a row, with its assertions and waits unchanged.

## Tasks

- [ ] Read the `e2e-windows-traces` of run 46825915647 (attempts 1 and 2) for the New chat and draft answers
- [ ] Find the cause and fix it without weakening the test

## Notes

- Found during STORY-86 (PR #109). Rerun once as a known-flake shape while this card is open.
- See BUG-40, BUG-43 and BUG-44.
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
