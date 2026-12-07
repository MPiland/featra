---
id: BUG-59
type: bug
title: Windows e2e update feed read stalls on loopback
status: Done
parent: FEAT-24
order: 7
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-59-windows-update-feed-stall
pr: "128"
created: 2026-12-06T23:30:00Z
history:
  - at: 2026-12-06T23:30:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-07T08:20:00Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-07T09:45:00Z
    field: status
    from: In Progress
    to: Acceptance
    by: developer
  - at: 2026-12-07T14:12:58Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-07T14:12:58Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

On the Windows CI runner, the main process's `net.fetch` of the e2e test's local feed (127.0.0.1) sometimes never
answers.

- **Where it happened:** runs 47694035452 and 47695914960 on PR #124.
- **What failed:** `update-check.spec.ts:25` and `updates.spec.ts:16`.
- **What the log shows:** main.log has "Updates: checking…" and nothing after it.
- **Reruns:** a rerun of the same commit passed.

BUG-57 bounds the wait at 30 s and logs it, but the e2e allows 5 s, so the stall would still fail CI. The cause is
unknown. BUG-40 sets the default session to connect directly, so WPAD isn't the cause.

## Acceptance criteria

- [ ] The cause is found from evidence (CI logs, traces, a soak run of the updater specs on Windows), not guessed.
- [ ] A fix for that cause, with a regression test that fails before the fix where it can be reproduced.
- [x] A Windows soak of the three updater specs passes 20 runs out of 20.
- [ ] If the cause is in the product, CHANGELOG.md has a plain-language line under Unreleased.

## Tasks

## Notes

- Found by the BUG-57 review.
- Soaks on windows-2025: the current code (fbc205f), run 47779021618, 140 of 140 (seven updater specs x 20); the code that stalled (560213b, `net.fetch` on the default session), run 47780344026, 250 of 250 (five specs x 50). Neither reproduced the stall, so the cause is not proven and no failing-first test exists; what the evidence rules out and what is still unknown is in decisions.md (BUG-59). The read no longer uses the default session since BUG-58. The e2e feed now prints each request it gets, so a repeat shows whether the read reached it.
