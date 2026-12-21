---
id: BUG-48
type: bug
title: macOS startup fetches the proxy script now and then
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-48-macos-proxy-fetch
pr: "165"
created: 2026-11-28T17:20:00Z
history:
  - at: 2026-11-28T17:20:00Z
    field: status
    from: null
    to: New
    by: session:story-76
  - at: 2026-12-21T17:32:55Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-21T17:32:55Z
    field: status
    from: New
    to: Done
    by: user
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

- [x] The source of the macOS fetch is found and recorded, and `startup-proxy.spec.ts` passes on macOS run after run

## Tasks

- [x] Net log of a failing macOS launch: which context asks
- [x] Narrow `startup-proxy.spec.ts` to what BUG-40 is about, with ADR 0073
- [x] Prove it still fails when the window's session waits on the script
- [x] Prove it passes on E2E (macOS) run after run

## Notes

Found by STORY-76's developer; not caused by STORY-76 (no startup code changed) and not fixed there.

Cause (BUG-48 developer, net log from soak run 50817934766, launch 14 of 27): not the system network context, which
got no proxy setting. As Chromium made the window's session (`featra`) it gave it the PAC URL and began fetching the
script at once; the GET reached the server at 41 ms and main's `setProxy` direct cancelled it at 43 ms. The default
session did the same at 58 ms, cancelled before it connected. Electron can't make a session with its proxy set first,
so the spec now checks that nothing waits on the script (ADR 0073).

Proof: soak runs 50823492810 and 50828220323 each passed `startup-proxy.spec.ts` 60 times on macOS (with
`update-startup-proxy.spec.ts`, 120 passed each), and PR #165's CI run 50828169315 passed E2E (macOS). A throwaway
spec that set the window's session back to the stalled script (run 50832622689, branch since deleted) failed the narrowed
check with `["/proxy.pac"]` still waiting. That run covered the check after startup only: a window session that waits on the
script at startup is caught by the chat list not showing in time, since the page's first answers would wait too.

Review fixes (PR #165): `update-startup-proxy.spec.ts` now waits for an ask that stays open (`proxy.waiting()`), not any
ask, since a session that went direct may have asked as it was made; only the update check's ask stays open, so a BUG-58
regression fails it. `startup-proxy.spec.ts` caps the startup asks at two, all for the script. ADR 0046 points to ADR 0073.
