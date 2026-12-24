# 0072 — Workflow settings wait for GitHub only as long as one `gh` call, and load once

Date: 2026-12-20 · Status: proposed

## Context

Project settings' Workflow page shows the Checks, Pull requests and UAT sections from one server call,
`checks.load` (STORY-56, STORY-11, STORY-93). Each section asked for it on its own, so the call ran three times. On the
server, the answer waited on GitHub detection: `git remote -v`, then `gh repo view` for visibility and `gh --version`
and `gh auth status` for whether PRs can open. Each `gh` call has 15 s (`runGh`), but the load as a whole had no
limit: two `gh` calls in a row could take 30 s, and on Windows `gh` runs through `cmd.exe`, where Node's timeout ends
the shell but can leave `gh` itself holding the output open. A `gh` stuck on sign-in or the network left every section
on "Loading…" with nothing said (BUG-29).

## Decision

Dev Lead decisions, BUG-29:

- **A load waits for GitHub detection as long as one `gh` call may take** (`GH_TIMEOUT_MS`, 15 s, now one constant
  in `gh-run.ts` that `runGh` and `repoIsPublic` use too). Detection and its limit start with the load, alongside the
  project scan, not after it. The limit follows `ghTimeoutMs` when a caller sets one, and 0 (what tests give a fake
  `gh`, BUG-28) waits as long as detection takes. The timer is the server's `Timers`, so a test moves it by hand.
- **Past the limit, or when detection fails, the section says so and shows the rest.** Where checks run keeps the
  user's choice. With none, no place is shown as chosen, since the checks themselves still wait on detection and may
  yet run on CI; either can be picked. Its reason and the Pull requests line read "Couldn't check GitHub. Open this
  page again to retry." (`GITHUB_COPY.unchecked`). The commands, proposals, PR and UAT settings load as usual.
- **Detection is not cancelled.** It goes on and stays cached for its minute (`DETECT_TTL_MS`), so opening the page
  again shows its answer once it has one. Until it answers, later loads and every save don't wait on it again: they
  answer at once as unchecked. Only the settings view is bounded: story PRs, merges and checks still ask
  `githubUse` and `github` as before, each `gh` call under its own limit. Amended by ADR 0074 (BUG-92): an answer
  that doesn't let GitHub be used is kept for 5 s, not a minute.
- **The page loads once.** The client's checks bridge shares one `checks.load` per folder while it runs, so the
  sections that show the checks wait on one answer.
- **No split of the answer.** A fast part (the config) before a slow one (GitHub) would need a second call or a
  streamed answer and a section half shown. With detection bounded and running alongside the scan, the page waits at
  most 15 s once a minute, and not at all while the detection is cached or still late. A save is a load too: while
  the detection is late it answers at once, but after the cache's minute it starts a new detection and can wait up to
  15 s, as a load does.

## Consequences

- No section of the Workflow page stays on "Loading…": it shows its settings, or why GitHub couldn't be checked, or
  the error of a load that failed.
- On a slow but working `gh`, the first visit after a minute can say GitHub couldn't be checked when a longer wait
  would have answered; opening the page again shows the cached answer.
- A hung `gh` still runs until its own limit ends it (or, on Windows, possibly longer); this ADR bounds the wait, not
  the process.
