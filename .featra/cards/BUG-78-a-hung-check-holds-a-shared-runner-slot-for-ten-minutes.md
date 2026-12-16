---
id: BUG-78
type: bug
title: A hung check holds a shared runner slot for ten minutes
status: In Review
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-78-check-slots
pr: null
created: 2026-12-15T17:11:03Z
history:
  - at: 2026-12-15T17:11:03Z
    field: status
    from: null
    to: New
    by: session:bug-69-74
  - at: 2026-12-16T09:00:00Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-16T15:00:00Z
    field: status
    from: In Progress
    to: In Review
    by: dev-lead
---

## Description

Story and bug checks share one command runner that runs at most two commands at once, across every project. A check
command that hangs keeps its slot until the run limit kills it, 10 minutes later. Two hung checks stop every other
story and bug check in every open project for that long. A bug's run whose own commit has moved on keeps its slot too,
though its result will be thrown away.

## Acceptance criteria

- [x] A run for a bug's commit that is no longer its own is stopped once a newer run of that bug is asked for, and
      frees its slot.
- [x] One card's hung check can't stop the checks of other cards from starting, for example by giving each card a
      fair turn, or by keeping a slot free of runs that have gone on too long.
- [x] How long a check may run before it is stopped can be set per project; 10 minutes stays the default.
- [x] Tests that hold a check command prove each of the above against real code, with no wait raised.

## Notes

- Found in the review of BUG-74, whose test hang this was the product side of. The tests are fixed there: a held run
  ends with its test. The product is not.
- Where: `work-checks.ts:18` makes the one runner (`createCommandRunner`, `check-requests.ts:167`, limit 2 by default);
  `RUN_TIMEOUT_MS` is 10 minutes (`check-run.ts:10`). `runLocal` (`bug-checks.ts:107-137`) lets a run whose own commit
  moved finish, and only then refuses to record it (line 132).
- The criteria above are options to weigh, not all required as written: cancelling superseded runs, per-card fairness
  in the runner, and a configurable timeout. Choose with the Dev Lead and record the choice in an ADR.
- Found: the runner had one line for every card, first come first served, so nothing kept one card's runs from taking
  every slot; and a replaced run (a story's stale run, a bug's run whose own commit moved) ran to its end before being
  thrown away, holding its slot and its card's next run.
- Fix (Dev Lead's choice: all three; ADR 0069): the runner moved to `check-runner.ts`. A card holds at most one slot,
  its further runs wait in their own line, and cards take turns. Each run gets an `AbortSignal`: a newer request stops
  a story's run at once, and a bug's once its own commit moved; its commands are killed with their children and it
  records nothing. A project sets `checkTimeoutMinutes` (1 to 240) in `.featra/config.yaml`; unset, the limit stays 10
  minutes. It applies to story, bug and feature checks.
- Regression tests: server `check-runner.test.ts` and `bug-checks-slots.test.ts`, story `story-checks-run.test.ts`
  (hung run stopped by a newer one), work-format `config.test.ts`. Each failed before the fix: fairness and round-robin
  "expected +0 to be 1" (card two never started); the default limit "expected +0 to be 1" (no timer); the project's
  limit "expected +0 to be 1"; stopped while waiting, the bug's replaced run and the story's hung run timed out (the run
  was never stopped); the config key "expected undefined to be null".
