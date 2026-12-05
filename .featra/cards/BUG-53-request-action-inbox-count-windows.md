---
id: BUG-53
type: bug
title: Request-action e2e Inbox count stays empty on Windows
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-53-inbox-count
pr: "120"
created: 2026-12-03T15:52:00Z
history:
  - at: 2026-12-03T15:52:00Z
    field: status
    from: null
    to: New
    by: developer
  - at: 2026-12-05T04:05:00Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-05T05:13:00Z
    field: status
    from: In Progress
    to: In Review
    by: developer
  - at: 2026-12-05T05:59:00Z
    field: status
    from: In Review
    to: Acceptance
    by: dev-lead
  - at: 2026-12-05T13:49:30Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-05T13:49:30Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

`apps/desktop/e2e/request-action.spec.ts:34` failed once on E2E (Windows) in CI run 47140713533 (PR #115, STORY-87).
At line 87, `expect(inboxEntry(page)).toContainText("1", { timeout: 15_000 })` saw the Inbox button stay "Inbox" for
the whole 15 s. The notification assertion just before it passed, the request card showed "Waiting for you" and the
chat was still "Working…". The test sets `inboxWaitMinutes: 0.05` (3 s) and unfocuses the window.

The test had passed in about a dozen earlier CI runs on all three OSes. STORY-87 changes only release tooling,
CHANGELOG.md and docs, with no app, client or server code, so the cause is outside that PR. Not yet found: a likely
area is the client's Inbox watch (`useInbox`, `inbox.watch(null, waitMs, cb)`) not re-emitting once the wait passes,
or the server's inbox wait timer, on Windows.

## Acceptance criteria

- [x] The cause is found and recorded in Notes. A regression test fails before the fix. (test: packages/server/test/inbox-clock-read.test.ts)
- [x] The spec passes 20 Windows CI runs in a row, with its assertions and waits unchanged. (soak run 47485657536)

## Tasks

- [x] Read the trace from run 47140713533 (artifact on the E2E (Windows) job) and the Inbox watch's wait timing
- [x] Find the cause and fix it without weakening the test

## Notes

- Found during STORY-87 (PR #115). Retry once as a known-flake shape while this card is open.

### Cause (2026-12-05)

- **What the trace shows.** The page's socket frames in the `e2e-windows-traces` artifact of run 47140713533 (times
  from the page's first frame):
  - At 9 ms the server answered the page's `inbox.watch` (`waitMs` 3000, every project) with an empty Inbox.
  - At 1,491 to 1,506 ms the server sent the request's `chat.event` approval, `inbox.asked` (`since` 15:44:16.272Z)
    and `needs.list` (waiting 1). That is why the notification and the request card were right.
  - The server owed an `inbox.list` push at about 4.5 s. None came. The last frame of any kind was a `chat.list` push
    at 1,574 ms, and the test gave up at about 16.9 s. The socket stayed open, with no reconnect, and the page sent
    only one `inbox.watch`, so the client's watch was never restarted or replaced.
  - The project has no git (`setupStatus` answered `no-git`), so no git work or index write was running.
  - So the client hook and the watch protocol were fine. The server's Inbox never told that watcher.
- **The cause in the code.** The Inbox hub (`packages/server/src/inbox.ts`) read the clock twice each time it looked:
  once to list the requests that have waited out the wait (`inboxOf`), then again to time the next one (`schedule`).
  Node runs a timer once its loop's clock has passed the wait. That clock is read at the start of each loop turn,
  while the request's time is read later in the turn, so the timer can run a millisecond or more before the request
  has waited by `Date.now`. On Windows, `Date.now` and libuv's timer clock come from different sources, which makes
  this more likely. If the millisecond passed between the two reads, the first read left the request out. The second
  read found nothing still to wait for, so no timer was set. The request was neither sent nor timed, and the Inbox
  showed nothing until some other change in that project. A new watch had the same gap.
- **What is inferred.** The trace proves that the server never pushed the Inbox. That this race is what happened on
  the runner is inferred: nothing logs the clock reads. The race fits every frame, and nothing else on the server's
  Inbox path can drop the push without a log line. A blocked event loop (BUG-46) would only make the push late. It
  would have to block for over 12 s to miss the test's wait, and this project had no git or index work to block on.
- **Failing first.** `packages/server/test/inbox-clock-read.test.ts` fakes only the clock and the timers. A timer runs
  1 ms early and the clock moves on as the Inbox reads it, and a watch starts as a request comes due. Before the fix,
  both tests failed: the watcher heard nothing and no timer was set ("expected [] to deeply equal [ 't1' ]",
  "expected [] to include 't1'").
- **The fix.** The hub reads the clock once per look and uses that time both to list what is due and to time what
  comes next. A request is always either sent or timed.
- **Also fixed (review).** A listener that stopped its own watch while it was being told still got a timer set for
  it afterwards, so the hub kept pushing to a listener that had gone. A stopped watch now sets no timer. The test
  "stops for good when the listener stops it as it is told" in `packages/server/test/inbox-hub.test.ts` failed first
  ("expected 1 to be +0": one timer left set).
- **Related.** BUG-50's `inbox.spec.ts:50` failure (run 46426081400) has the same shape: a no-git project, `inbox.asked`
  and `needs.list` sent, and the 3 s `inbox.list` never pushed. This fix likely closes that half of BUG-50 too.
- **Soak (2026-12-05).** Soak run 47485657536 on 6f1c1a5 ran `request-action.spec.ts`, `inbox.spec.ts` and
  `taskbar-badge.spec.ts` 20 times each on Windows (`--repeat-each 20 --max-failures 1`): 60 passed, none failed.
