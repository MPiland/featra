---
id: BUG-53
type: bug
title: Request-action e2e Inbox count stays empty on Windows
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
created: 2026-12-03T15:52:00Z
history:
  - at: 2026-12-03T15:52:00Z
    field: status
    from: null
    to: New
    by: developer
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

- [ ] The cause is found and recorded in Notes. A regression test fails before the fix.
- [ ] The spec passes 20 Windows CI runs in a row, with its assertions and waits unchanged.

## Tasks

- [ ] Read the trace from run 47140713533 (artifact on the E2E (Windows) job) and the Inbox watch's wait timing
- [ ] Find the cause and fix it without weakening the test

## Notes

- Found during STORY-87 (PR #115). Retry once as a known-flake shape while this card is open.
