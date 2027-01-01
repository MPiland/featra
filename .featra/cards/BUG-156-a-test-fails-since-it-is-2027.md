---
id: BUG-156
type: bug
title: A test fails since it is 2027
status: Done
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
created: 2027-01-01T02:36:59Z
history:
  - at: 2027-01-01T02:36:59Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2027-01-01T14:47:38Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2027-01-01T14:47:38Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

Every full check and every CI run fails since it became 2027 in UTC. A test of the decisions log expects an entry dated 2026,
but lets the log use the computer's own clock. Featra itself is right: it writes today's date.

## Acceptance criteria

- [x] The test passes whatever today's date is, and expects the whole date, not only the year
- [x] No other test, the Electron ones included, compares a fixed date with one from the computer's clock
- [x] Featra's own dates are right across New Year

## Tasks

## Notes

- `log-writer.test.ts`, "keeps the user's change: the write starts again from what is there now": the writer now has the
  fixed clock the rest of the file uses. It failed before that, with `2027-01-01` where it expected `2026-`.
- Searched: each use of the real clock in the tests and the Electron journeys, the fixed dates they expect, and where Featra
  shows or reads a date. Nothing else depends on the year. The burn-up chart is the only place that shows dates, as month
  and day without a year, and its test has a fixed clock.
