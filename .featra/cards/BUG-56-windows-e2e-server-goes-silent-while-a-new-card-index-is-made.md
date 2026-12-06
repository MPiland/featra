---
id: BUG-56
type: bug
title: Windows e2e server goes silent while a new card index is made
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-56-card-index-journal
pr: "122"
created: 2026-12-06T14:56:00Z
history:
  - at: 2026-12-06T14:56:00Z
    field: status
    from: null
    to: New
    by: developer
  - at: 2026-12-06T14:56:00Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-06T15:48:33Z
    field: status
    from: In Progress
    to: In Review
    by: developer
  - at: 2026-12-06T17:56:29Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-06T17:56:29Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

`apps/desktop/e2e/design-review.spec.ts:156` ("a story with no screenshots moves on to Acceptance without it") failed
on E2E (Windows) in CI run 47564725554 (PR #121, STORY-89). At `proof-setup.ts:36` the test opened Settings, then
Project › Workflow, and the Proof region wasn't there after 5 s. The commit under test changed only a card file. The
same code passed in run 47538402900. The traces are from the run's `e2e-windows-traces` artifact. Times are from the
page's socket frames, counted from the page's first frame.

- **What the page showed.** Settings › Project › Workflow showed "Progress and review" and "Agents", then three
  "Loading…" lines where the Proof and checks sections go. Their data never came.
- **What the server answered.** At 0 ms the page sent `work.watch`, `project.setupStatus`, `chat.list`,
  `inbox.watch`, `inbox.asked` and `needs.watch`. The server answered the Inbox and needs requests within 10 ms,
  `setupStatus` at 115 ms and `chat.list` at 156 ms. It never answered `work.watch`, the launch's first scan of the
  new project.
- **Then nothing.** At 1,078 ms the page sent `work.unwatch`, and at 1,141 ms `checks.load` twice and `proof.load`.
  None was answered before the test gave up at about 6.2 s. The server sent no frame at all after 156 ms. The socket
  stayed open.
- **`work.unwatch` does no I/O.** It only drops a watch and answers `null`. A server that doesn't answer it for 5 s
  isn't running its event loop. `main.log` has no server line after "Page connected". The stall log writes its line
  only once the loop runs again, so the server was still blocked when the log was kept.

Seen again after this card was written:

- Run 47675429133 (PR #123, head b73d450), E2E (Windows): `merge-story.spec.ts:19` failed at `draft-chat.ts:28`. The
  sent message never showed in the chat log. The app's `main.log` has "Server: The server was blocked for 5174 ms"
  6 s after the page connected, right after a new project was opened: the same shape.

The same shape, the first scan never answered and then silence, failed on `main` before STORY-89:

- Run 47528125633 (`main`, 2026-12-05), E2E (Windows): `design-review.spec.ts:104` and `:165`, both at
  `proof-setup.ts:36`. `work.watch` was never answered. `work.unwatch`, `checks.load` and `proof.load` got no answer.
- BUG-50's `proof-preview.spec.ts:15` failure (run 46426081400): `work.watch`, `chat.list`, both `checks.load` and
  `proof.load` were not answered within 5 s of launch.

STORY-89 isn't the cause:

- It changes no server code. Its update host runs in main, not in the server process.
- In an e2e run its update host only registers two IPC handlers. `updateSource` returns null without
  `FEATRA_UPDATE_FEED`, and `main.log` has no "Updates: checking" line.
- The failure is on `main` without it.

## Acceptance criteria

- [x] The cause is found and recorded in Notes. A regression test fails before the fix. (test: packages/server/test/card-index.test.ts)
- [x] The spec passes 20 Windows CI runs in a row, with its assertions and waits unchanged. (soak: run 47672715776, 20 of 20)

## Tasks

- [x] Read the traces of runs 47564725554 and 47528125633 and find what the server was doing
- [x] Fix the cause without weakening the test
- [x] Soak the spec 20 times on Windows

## Notes

- Found during STORY-89 (PR #121). Kept files: the `e2e-windows-traces` artifacts of runs 47564725554 and 47528125633.
- See BUG-46 (the card index's journal blocks the server on Windows) and BUG-50 (the server goes silent mid-test).

### Cause (2026-12-06)

- **The first open of a new index still writes through a rollback journal.** BUG-46 moved the card index to
  write-ahead logging, but `openCardIndex` switches to it only after `open()` has already written. On a new file,
  `open()` runs the schema's three `CREATE TABLE`s and the `meta` insert in SQLite's default rollback-journal mode, and
  the switch to WAL is a write too. A probe that watched `.git/featra` while a new index opened saw
  `index.sqlite-journal` made and deleted 5 times, then `-wal` and `-shm` made.
- **Why it blocks.** BUG-46 found this on the runner: a journal file another program holds, likely a virus scanner
  opening the new file, makes SQLite wait inside the synchronous `node:sqlite` call. It waits up to the 2 s busy
  timeout plus its own Windows I/O retries. BUG-46 measured about 2 s per held journal ("The server was blocked for
  2076 ms"). Five journals in one open can block the event loop for up to about 10 s.
- **Why at launch.** Every e2e test makes a new git project, so the launch's first `work.watch` scan always makes a
  new index. Tests that open Settings › Project right after launch, such as `design-review` and `proof-preview`, need
  `proof.load` within 5 s of that scan, so they fail when the open stalls. A test whose first wait starts later, or
  is longer, likely hides the stall.
- **What the traces prove.** The silence starts while the first scan runs, during the time that scan makes the new
  index. Even `work.unwatch`, which does no I/O, gets no answer, so the event loop was blocked.
- **What is inferred.** That the journal was held during the open is inferred, as in BUG-46: the log line that would
  time the stall was never written, because the loop was still blocked when the log was kept. No test makes Windows
  Defender hold a file.
- **The fix.** The index sets its journal before its first write, not after. A new file (no pages yet) is switched to
  an in-memory journal, then to WAL, so making a new index writes no rollback-journal file. A probe of that order saw
  no `-journal` file, only `-wal` and `-shm`. The rebuild path (a corrupt file, deleted first) opens a new file the
  same way. An existing index switches to WAL as before. A file system that refuses WAL keeps a rollback journal, as
  before, and logs it.
- **Failing first.** Two tests in `packages/server/test/card-index.test.ts` watch the index's folder and fail if
  `index.sqlite-journal` is ever made. "makes a new index without a rollback journal" opens a new index and writes
  owners. "rebuilds a broken index without a rollback journal" opens a file that isn't a database, so the index is
  rebuilt. With `open()`'s old order, both failed on Windows and on Linux (WSL Ubuntu, the real `card-index.ts`): the
  folder saw `index.sqlite-journal` made. After the fix neither sees it, only `-wal` and `-shm`. They need no virus
  scanner.
- **Why not a folder where the journal goes.** The first version of the test put a folder at `index.sqlite-journal`,
  so a write through a journal failed. That works only on Windows. On Linux, once the file has pages, SQLite's
  hot-journal check opens any `-journal` path before a read, so the folder failed the fixed code too, with "disk I/O
  error" (errcode 266) at `quick_check`. That was the Gate (Ubuntu) failure on PR #122, run 47672663085. A probe in
  WSL showed it. The rebuild's `rmSync` of the journal also throws on a folder.
- **Soak.** `design-review.spec.ts` and `proof-preview.spec.ts` passed 20 of 20 Windows runs on this branch (run
  47672715776).
- **Also seen, not this bug.** On run 47528125633 the server logged "The server was blocked for 832 ms" (and 1201 ms)
  before it listened, while it started. That stall was over before the page connected, so it didn't fail the test.
