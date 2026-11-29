---
id: BUG-48
type: bug
title: macOS startup fetches the proxy script now and then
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
created: 2026-11-28T17:20:00Z
history:
  - at: 2026-11-28T17:20:00Z
    field: status
    from: null
    to: New
    by: session:story-76
---

## Description

E2E (macOS) on PR #97 (run 46167678460, job 141048741355) failed `startup-proxy.spec.ts:46`: the stalled proxy script
was asked for once (`["/proxy.pac"]`) by the time the chat list showed. The same product code passed it on macOS in run
46166189247, so it is intermittent.

What the evidence shows (e2e-macos-traces artifact):

- The window is not waiting on it: its trace has only the client's files and the socket to 127.0.0.1, and main.log has
  "Page connected" 33 ms after the page got the server's address. BUG-40's behaviour (the socket never waits on the
  proxy) holds.
- So the fetch came from a network context other than the window's (`featra`) and the default session, both set
  direct in `window.ts`. The Browser pane's (`featra-browser`) and the dev pages' sessions are made lazily and weren't in
  this test. Likely Chromium's own system network context on macOS (used for things like certificate fetches), which
  `--proxy-pac-url` also configures and `session.setProxy` doesn't reach.

To do: confirm with a net log (`--log-net-log`) on a macOS run which context asks; then either make that context direct
or narrow the test to the window's own requests, with the reason recorded.

## Acceptance criteria

- [ ] The source of the macOS fetch is found and recorded, and `startup-proxy.spec.ts` passes on macOS run after run

## Tasks

- [ ] Break down when picked up

## Notes

Found by STORY-76's developer; not caused by STORY-76 (no startup code changed) and not fixed there.
