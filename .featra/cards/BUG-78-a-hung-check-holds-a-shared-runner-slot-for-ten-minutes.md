---
id: BUG-78
type: bug
title: A hung check holds a shared runner slot for ten minutes
status: New
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
created: 2026-12-15T17:11:03Z
history:
  - at: 2026-12-15T17:11:03Z
    field: status
    from: null
    to: New
    by: session:bug-69-74
---

## Description

Story and bug checks share one command runner that runs at most two commands at once, across every project. A check
command that hangs keeps its slot until the run limit kills it, 10 minutes later. Two hung checks stop every other
story and bug check in every open project for that long. A bug's run whose own commit has moved on keeps its slot too,
though its result will be thrown away.

## Acceptance criteria

- [ ] A run for a bug's commit that is no longer its own is stopped once a newer run of that bug is asked for, and
      frees its slot.
- [ ] One card's hung check can't stop the checks of other cards from starting, for example by giving each card a
      fair turn, or by keeping a slot free of runs that have gone on too long.
- [ ] How long a check may run before it is stopped can be set per project; 10 minutes stays the default.
- [ ] Tests that hold a check command prove each of the above against real code, with no wait raised.

## Notes

- Found in the review of BUG-74, whose test hang this was the product side of. The tests are fixed there: a held run
  ends with its test. The product is not.
- Where: `work-checks.ts:18` makes the one runner (`createCommandRunner`, `check-requests.ts:167`, limit 2 by default);
  `RUN_TIMEOUT_MS` is 10 minutes (`check-run.ts:10`). `runLocal` (`bug-checks.ts:107-137`) lets a run whose own commit
  moved finish, and only then refuses to record it (line 132).
- The criteria above are options to weigh, not all required as written: cancelling superseded runs, per-card fairness
  in the runner, and a configurable timeout. Choose with the Dev Lead and record the choice in an ADR.
