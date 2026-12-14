---
id: BUG-66
type: bug
title: A UAT follow-up run can fail to start after a commit made from another worktree
status: In Progress
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
created: 2026-12-13T06:00:00Z
history:
  - at: 2026-12-13T06:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-14T15:12:30Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
---

## Description

After a story is marked Done again by a commit on the feature branch made from another worktree, the app can fail to
notice the change. No updated work list arrives and the Tester's follow-up run never starts.

## Acceptance criteria

- [ ] A commit to the feature branch made from another worktree updates the work list and starts the follow-up run
      every time.
- [ ] A regression test that reproduces the missed change fails before the fix.

## Notes

- Seen in CI on PR #140 (run 49063831075, head 1e8b998d, E2E Windows): `uat-failure.spec.ts:27` hit its 60 s timeout
  at the poll on lines 96–100. The websocket trace shows no events for about 47 s after the test's `commitOnBranch`;
  main.log has no errors. It had passed in the 39 earlier Windows runs checked.
- Suspects: the work watcher missing a ref change made from a side worktree (work-watch-targets.ts), or a stalled
  scan (uat-service.ts observe → needsTester).
