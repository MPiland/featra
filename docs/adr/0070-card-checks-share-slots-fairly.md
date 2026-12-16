# 0070 — Card checks share the runner's slots fairly, a replaced run stops at once, and a project sets its run limit

Date: 2026-12-16 · Status: proposed

## Context

A story's checks and a bug's share one command runner (`createCommandRunner`, STORY-56, STORY-100), made once for
every open project: at most two commands run at once, and each is killed after ten minutes (`RUN_TIMEOUT_MS`). A check
command that hangs keeps its slot for those ten minutes (BUG-78), and two hung cards stop every other card's checks.

- **A replaced run kept running.** A story's run that a newer request made stale ran to its end and was then thrown
  away. A bug's run whose own commit had moved (ADR 0068) ran to its end too, and only recording refused it. Either
  kept its slot, and its card's next run waited behind it, for a result nobody would see.
- **The runner had one line for everyone**, first come first served. That did no harm yet: `check-requests.ts`
  already keeps a card to one run at a time, and a run's check command and linked tests run one after another, so a
  card never asked for two slots at once, and one hung card held only one slot. The runner itself, though, promised
  nothing about it to any other caller.

And ten minutes is right for some projects and far too short or too long for others. So the real gain here is stopping
replaced runs and a project's own limit; the runner's per-card rule guards against future callers.

## Decision

Dev Lead decisions, BUG-78:

- **A replaced run stops at once.** When a newer run of a card is asked for while one runs, the run in flight is
  stopped if the newer one replaces it: its commands are killed with their children (`runCommand`'s existing
  `taskkill /T` or process-group kill), one still waiting for a slot leaves the line without starting, its slot is
  free at once, and its result is never recorded. Each run of a card gets an `AbortSignal` (`check-requests.ts`), and
  the run says what "replaced" means for it (`supersededWhen`):
  - A **story's** run is replaced by any newer request: it is stale then (STORY-56), its result worthless.
  - A **bug's** local run is replaced only once its own commit has moved: a newer request reads the bug's own commit
    again (`ownMovedWhen`) and stops the run when it is another commit, or the bug's card is gone (`ownMovedFrom`). A
    project that couldn't be read for a moment, or a commit git couldn't give, stops nothing. A bug's requests come
    from every move of its branch, most of them commits of cards that leave its own commit where it was (ADR 0068);
    stopping on each would never let a bug's run finish. A run stopped so records nothing, as recording would refuse
    it anyway.
  - A burst of requests for a story now runs its command once, not twice: the run in flight is stopped, usually before
    its command starts. (story-checks-run.test.ts's burst test says so now.) Requests that arrive while a run is in
    flight still coalesce: they stop it and run the card's checks once more between them, not once each
    (check-requests.test.ts, "runs the card's checks once more between them, not once each").
  - Closing the checks stops every run in flight, those still waiting for a slot too, so none starts after it.
- **One slot per card, and cards take turns** (`check-runner.ts`), as a guarantee of the runner for any caller. A card
  holds at most one slot at a time; its further runs wait in a line of its own, and the cards waiting are served in
  turn: a card that just had a slot goes behind the cards waiting when its run ends. A card is `keyOf` its project and
  id, so two projects' cards with one id are two cards. No caller asks for two runs of a card at once today (Context),
  so this changes nothing in production now. Rejected: a slot kept free of runs that have gone on too long (a "slow
  lane"): it needs a threshold of its own and still lets two hung cards fill the other slots.
- **A project sets its own run limit** in its config file, `.featra/config.yaml`, where its other check settings are
  (`checksWhere`, `checkCommand`): `checkTimeoutMinutes`, a whole number of minutes from 1 to 60 (`isCheckMinutes`,
  `CHECK_MINUTES_MAX`, sharing `isWholeMinutes` with `prRefreshMinutes`). Unset (null, the default), the limit stays
  ten minutes. It applies to a story's, a bug's and a feature's checks (`runLimitMs`), each command alike, the linked
  tests included. No Project settings field is added for it: it is a key of the file, like `devServerInstall`. A
  config value that isn't such a number makes the config invalid, as any bad key does.
- Every check command's limit is one helper (`limitedRun`), on injectable timers (`checkTimers`, real ones by default),
  as PR reads' are, so a test moves the clock by hand instead of waiting: a card's in the runner, and a feature's.

## Consequences

- A hung check of one card holds one slot, as before, but now only until its project's limit or a newer run replaces
  it. Two different cards' hung checks can still fill both slots until their limit: a project whose checks may hang
  sets a shorter limit.
- A story's run replaced by a newer request is killed mid-command; whatever it was doing in the worktree stops there.
- A bug's run costs one extra scan and own-commit read for each request that arrives while it runs.
- The limit is per project; the app-wide default stays ten minutes, and the per-project value has no UI yet.
- **The limit is capped, not confirmed** (Dev Lead, review of PR #155). `checkTimeoutMinutes` comes from the committed
  config, which a cloned repository or a story's agent can change, and it doesn't go through the confirm step
  `checkCommand` does. It can't make Featra run anything new, only let a confirmed command run longer, so a cap is
  enough: at most an hour, which bounds how long a changed config can make one card hold a slot.
- "Its slot is free at once" waits for the killed command's output pipes to close. A process that escapes the killed
  tree and keeps them open still holds the slot, past the limit too; this was so before, and is BUG-80.
