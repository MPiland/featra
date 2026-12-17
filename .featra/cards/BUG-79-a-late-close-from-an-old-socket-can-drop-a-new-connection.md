---
id: BUG-79
type: bug
title: A late close from an old socket can drop a new connection
status: Done
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-79-stale-close
pr: null
created: 2026-12-16T11:00:00Z
history:
  - at: 2026-12-16T11:00:00Z
    field: status
    from: null
    to: New
    by: session:bug-76
  - at: 2026-12-16T19:10:00Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-16T19:30:00Z
    field: status
    from: In Progress
    to: In Review
    by: dev-lead
  - at: 2026-12-17T03:52:03Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-17T03:52:03Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

The page talks to Featra's local server over one socket. When that socket closes, the client forgets it and fails
every call still waiting. It doesn't check that the socket that closed is the one it is using. If an old socket's close
comes after the client has opened a new one, the client forgets the new socket too, fails the calls waiting on it with
"Lost the connection", and drops every watch, which then start over.

## Acceptance criteria

- [x] A regression test reproduces it with the real client and only the socket faked: a call on a second socket is waiting when the first socket's close arrives. The test fails before the fix, because that call is rejected and the second socket is forgotten.
- [x] A close from a socket the client no longer uses changes nothing: calls and watches on the current socket carry on.
- [x] A close from the current socket still fails its waiting calls and drops its watches, as today.
- [x] The fix doesn't raise a wait or add a sleep.

## Tasks

## Notes

- Code: `packages/client/src/server-client.ts`, the "close" listener in `connect` (about lines 108-113). It sets
  `socket = null`, calls `failAll(SERVER_LOST)`, clears `byId` and drops every watch, whichever socket closed.
- How an old socket's close can come late: a socket whose connect failed reports "error" and then "close". The client
  clears `socket` on the failed connect, so the next call can open a new socket before that close arrives.
- Found in review of BUG-76's fix. Not yet seen in a user's project or in CI.
- Found: the cause is as described. The "error" of a failed connect rejects it and `send`'s catch clears `socket`, so
  the next call opens a new socket; the old socket's "close" then cleared `socket`, failed every pending call with the
  connection lost and dropped every watch.
- Fix: the client keeps the open socket in use (`live`, set on "open"), and a close from any other socket changes
  nothing. A socket that closes before it opens rejects its connect, so a close with no "error" first still fails the
  call and the next call connects again. No wait or sleep added.
- Regression test: client `server-client-stale-close.test.ts`, the real client with only the socket faked. Before the
  fix the call on the new socket rejected with "Lost the connection to Featra's local server. Try again.", the watch
  missed its push ("expected [ 'answer' ] to deeply equal [ 'answer', 'push' ]"), and a close before open left the
  call waiting until the test timed out. The current socket's close still fails its call and drops its watch.
- Review fix: each connect takes a generation number, and `close()` takes one and clears `live`. Only the newest
  connect's "open" sets `live`; a call whose socket isn't `live` fails with the connection lost; a late connect failure
  clears only its own attempt. Tests for `close()` then a call, with the old close landing before and after the new
  socket opens, a late failed connect after `close()`, and an old socket's late "open", all failed on the first round's
  code: the next call opened a third socket, the call cut off by `close()` never settled, or the old socket's close
  failed the new socket's call.
