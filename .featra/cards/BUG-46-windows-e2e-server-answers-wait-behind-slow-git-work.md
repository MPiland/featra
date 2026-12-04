---
id: BUG-46
type: bug
title: Windows e2e server answers wait behind slow git work
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-46-windows-e2e-server-waits
pr: https://github.com/MPiland/featra/pull/116
created: 2026-11-27T14:11:58Z
history:
  - at: 2026-11-27T14:11:58Z
    field: status
    from: null
    to: New
    by: session:bug-40
  - at: 2026-12-03T17:11:58Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-03T22:20:00Z
    field: status
    from: In Progress
    to: In Review
    by: session:bug-46
  - at: 2026-12-03T23:39:13Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-03T23:39:13Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

BUG-40's soaks of E2E (Windows) on PR #93 failed several tests whose page socket opened at once (so not BUG-40). In
each, a server answer the test waits on came after the default 5 s, behind other git work that was slow on the
runner. BUG-44 fixed the first scan's queue; these remain. Times are from the page's socket frames in the app's trace.

Start → feature branch (the BUG-44 kind):

- `ci-proven.spec.ts:58`, run 45968240720 attempt 14, job 140452173354: `draft.approve` took 3.6 s (1,735 to
  5,384 ms). `feature.start`, sent at 2,734 ms, had not made `feature/2-shaping` when the test's poll ended.
- Start branch not made in time: `proof-capture` (run 45888994492 attempt 16, job 140195918477), `work-layout` (attempt
  18, job 140201862119), `story-pr` (attempt 36, job 140250043988), and `proven-story.ts:80` in `auto-merge` (run
  45935606968 attempt 2, job 140300643270).
- Possibly the same, to confirm: `draft-chat.ts:30` in `abandon-story` (run 45935606968 attempt 8, job 140315999087)
  and `update-card.spec.ts:44` (attempt 22, job 140350965846).

Project settings wait behind the first scan:

- `story-pr.spec.ts:47`, run 45968240720 attempt 19, job 140472702177 (BUG-42's line): the "Open story PRs
  automatically" switch wasn't there after 5 s. `proof.load`, sent at 187 ms, answered at 5,257 ms, with the launch's
  first `work.watch` (5.3 s). `chat.list` took 3.1 s.
- `proof-setup.ts:48` in `proof-preview.spec.ts`, run 45888994492 attempt 10, job 140176871438: "Saved" not shown in
  the Proof region after 5 s. `proof.load` answered with the first `work.watch` at 1,651 ms; `checks.load` took 2.4 s.
  The first `proof.set` answered 2.9 s after it was sent and the second not within the wait. The first answer already
  held the second's change.

## Acceptance criteria

- [x] The cause is found for each test above and recorded in Notes with timings: which server work each answer waits behind, and why it is slow on Windows. Tests with another cause are split into their own bugs. A regression test fails before each fix.
- [x] Settings' project loads and saves, and Start, answer within the tests' default wait on E2E (Windows), fixed at the cause. No assertion is weakened, deleted or reordered, and no wait is raised.
- [x] The tests above pass 20 E2E (Windows) runs in a row.

## Tasks

- [x] Time the server's queue on a Windows runner for each failure from the kept traces
- [x] Fix the cause without weakening the tests

## Notes

- Found by BUG-40. Kept files: the `e2e-windows-traces` artifacts of runs 45888994492, 45935606968 and 45968240720 for
  the attempts above.
- See BUG-44 (first scan's queue, Start) and BUG-42 (`story-pr.spec.ts:47`, closed by BUG-44).

### Cause (BUG-46 session, 2026-12-03)

- **Measured on the runner.** The server now logs slow answers, slow work scans and a blocked event loop to the host's
  log. In a full-suite soak on this branch before the fix (run 47176290393), `stop-resume-story` failed and its
  `main.log` read: "Work scan without git took 2163 ms", "The server was blocked for 2076 ms", then 1955 ms and
  1860 ms. A scan without git reads a few card files and writes the SQLite index. Here the same scan takes 10 to 20 ms.
  The only work in it that can block is the index's synchronous `node:sqlite` write.
- **Why it blocks.** The index used SQLite's default rollback journal: every write made a journal file in
  `.git/featra`, synced it and deleted it. On Windows, another program holding the file, such as a virus scanner
  opening the new journal, makes SQLite wait. It waits inside the synchronous call, up to the 2 s busy timeout plus its
  own Windows I/O retries. That holds the event loop, so every answer waits. Every scan rewrote the owners table, even
  when nothing had changed, so each scan risked the wait.
- **The failures.** All fit 2 s stalls in a row:
  - Approve's 4.3 s (attempt 1 of run 47154983980) is about two scans' writes.
  - Start waited behind Approve, then made its own branch past the poll.
  - The draft tool's answer took 4.3 s: its scans rewrite the index.
  - Settings' `proof.load` and `checks.load` each wait for a fresh scan, so they sat behind the first scans' stalls,
    as did the bunched `chat.list` and `setupStatus` answers at 6.9 s.
  - BUG-50's silent server has this shape too.
- **The same stall on a desktop.** Locally, a second connection holding a read transaction on the index makes a scan
  block for 2 s and then fail with "database is locked" (`card-index-writes.test.ts`, before the fix).
- **What is inferred.** That a virus scanner is what held the journal on the runner is inferred, not reproduced: no test
  makes Windows Defender hold a file. The runner's log shows 2 s blocks during scans that only wrote the index, the
  local test shows the same 2 s block from another program holding the file, and after the fix the 20-run soak had no
  block. The holder on the runner was never seen directly.
- **Failing first.** Before the fix, `card-index-writes.test.ts` failed both tests: the unchanged scan still wrote
  (`data_version` "expected 2 to be 1"), and the scan beside a reader failed with "Error: database is locked" after
  about 2.6 s. The run's output was kept in the session's scratchpad (`red.txt`), not in the repository; this is its
  summary.
- **The fix.**
  - The index uses write-ahead logging (`journal_mode = WAL`, `synchronous = NORMAL`): there's no journal file per
    write, and a reader never holds up a writer.
  - A scan that resolves the same owners writes nothing.
  - The timing lines stay in the host's log.
- **Split out.** `story-pr.spec.ts:18` at `draft-chat.ts:34` in run 47154983980 attempt 2 had another cause: the Stop
  locator matched the project switcher "featra-draft-e2e-HisTOP". It is now BUG-54.
- **Proof.** After the fix, the whole E2E suite passed 20 Windows runs in a row (soak run 47181634304: 2,140 passed, 0
  failed, 80 skipped by platform), and PR #116's CI passed on every OS (run 47181628885).
- **Review fixes (PR #116).** Each was failing first in `card-index.test.ts` or `slow-log.test.ts`:
  - Another program holding the file while the index opens made the old code delete it as corrupt; on Windows the
    delete failed with "EPERM, Permission denied". Now a lock fails the open as "database is locked" and nothing is
    deleted. Only a failed check, a corrupt file or another schema version rebuilds, deleting the logs first.
  - Where write-ahead logging is refused (a network share, `\\wsl.localhost`), the index keeps a rollback journal and
    logs it. Before, nothing was logged.
  - Two connections: one wrote owners, another changed them, and the first skipped writing its owners again (it read
    the other's). It now reads the owners again once `PRAGMA data_version` says another connection wrote.
  - The stall check woke the server 10 times a second; it now checks four times a second, logging the same 0.5 s
    blocks.
