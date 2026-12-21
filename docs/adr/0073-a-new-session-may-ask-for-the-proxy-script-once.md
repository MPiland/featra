# 0073 — A session may start fetching the proxy script as it is made; nothing waits on it

Date: 2026-12-21 · Status: proposed

## Context

ADR 0046 makes the window's session (`featra`) and Electron's default session direct, so the page never waits on the
system's proxy settings. `startup-proxy.spec.ts` checks it with a proxy script that never answers
(`--proxy-pac-url`), and asserted that nothing ever asked for the script. On E2E (macOS) that failed now and then:
the script was asked for once by the time the chat list showed (BUG-48; PR #97's run 46167678460).

The card's guess was Chromium's system network context. A net log (`--log-net-log`) of a failing launch (soak run
50817934766, the 14th of 27 launches) shows otherwise:

- Three network contexts: one made at startup, in memory (the system's), one in memory at 38 ms (`featra`) and one
  persistent at 45 ms (the default session). The system's context got no proxy setting and asked for nothing.
- As `featra` was made, Chromium gave it the platform's setting (the PAC URL) and its proxy service began fetching the
  script at once, with no request of the page behind it. The GET reached the script's server at 41 ms; main's
  `setProxy({ mode: "direct" })` arrived at 43 ms and cancelled it, closing the connection.
- The default session did the same at 58 ms, and `setProxy` cancelled it in the same millisecond, before it
  connected.
- The page's socket to the local server, at 688 ms, resolved `DIRECT` and waited on nothing.

So whether the script's server sees an ask comes down to a race of a few milliseconds that the app does not control.
Electron makes a session's network context, with the platform's proxy setting, as the session is made. No option of
`session.fromPartition` sets the proxy first, and `setProxy` can only follow. The other ways out don't hold:

- `app.setProxy` sets the system's context, which isn't the one asking.
- `--no-proxy-server` from main makes every context start direct. But it overrides the platform's setting everywhere,
  and the sessions that must keep it (the update check, ADR 0046's dev-server captures, the Browser pane) would each
  start direct and only then be switched back with `setProxy({ mode: "system" })`. That is the same race the other
  way round, so a first request could go out direct on a network that only reaches the internet through its proxy.
  It would also stop the e2e runs from faking the platform's proxy setting, which `update-proxy.spec.ts` and
  `update-startup-proxy.spec.ts` rely on.

## Decision

The product is unchanged. `startup-proxy.spec.ts` checks what BUG-40 is about: nothing waits on the proxy script.
When the chat list shows, no ask for the script is still open (each one at startup was dropped as its session went
direct), and in the second after nothing new asks and nothing is waiting. The spec keeps Chromium's net log with a
failed test's output, so a failure shows which context asked.

## Consequences

- A window whose session waits on the proxy script still fails the test. At startup, the page's first answers would
  wait on the script, so the chat list would not show in time. After startup, the ask would stay open, since the script
  never answers: a throwaway spec that put the window's session on the script then failed the check with
  `["/proxy.pac"]` waiting (soak run 50832622689). That run proved the check after startup only.
- The startup asks are capped at what the net log shows: at most two, one each from the window's and the default
  session, all for the script.
- `update-startup-proxy.spec.ts` waits for an ask that stays open, not just any ask, since a session that went direct
  may have asked too. Only the update check's ask stays open, so a check that stopped keeping the system's settings
  (BUG-58) fails it.
- With a proxy script set on the computer, each launch may start one fetch of it per session it makes, and drops each
  within milliseconds. Nothing waits on them.
- If a later Electron lets a session be made with its proxy setting, the spec can again ask for no fetch at all.
