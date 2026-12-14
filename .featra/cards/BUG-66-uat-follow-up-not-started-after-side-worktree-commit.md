---
id: BUG-66
type: bug
title: A UAT follow-up run can fail to start after a commit made from another worktree
status: Done
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: null
pr: null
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
  - at: 2026-12-14T17:30:00Z
    field: status
    from: In Progress
    to: Acceptance
    by: dev-lead
  - at: 2026-12-14T21:36:41Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-14T21:36:41Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

After a story is marked Done again by a commit on the feature branch made from another worktree, the app can fail to
notice the change. No updated work list arrives and the Tester's follow-up run never starts.

## Acceptance criteria

- [x] A commit to the feature branch made from another worktree updates the work list and starts the follow-up run every time. (test: packages/server/test/uat-back.test.ts::BUG-66: a fix committed from a checkout of the feature's branch that goes right after > keeps the follow-up's Tester on the branch once that checkout is removed, and the Tester picks the run; packages/server/test/uat-back.test.ts::BUG-66: a fix committed from a checkout of the feature's branch that goes right after > starts the Tester once that checkout leaves the branch, when its start couldn't be committed there; packages/server/test/uat-back.test.ts::BUG-66: a fix committed from a checkout of the feature's branch that goes right after > starts the Tester once that checkout is gone, when its start couldn't be committed there)
- [x] A regression test that reproduces the missed change fails before the fix. (test: packages/server/test/uat-back.test.ts::BUG-66: a fix committed from a checkout of the feature's branch that goes right after > keeps the follow-up's Tester on the branch once that checkout is removed, and the Tester picks the run)
- [x] A Tester start that git refuses to record shows in the Inbox with git's reason and Try again, which starts the Tester. The item goes once a start or the Tester's scenarios are recorded or the feature leaves UAT. (test: packages/server/test/uat-stalled.test.ts::BUG-66: a Tester's start that git refuses to record shows in the Inbox; packages/server/test/uat-stalled.test.ts::BUG-66: what a refused start leaves stays retryable, and no more (PR #146 review); packages/client/test/components/uat.test.tsx::BUG-66: the Inbox says when a Tester couldn't start; apps/desktop/e2e/uat-start-refused.spec.ts::A Tester's start that git refuses shows in the Inbox, and Try again starts it)

## Tasks

## Notes

- Seen in CI on PR #140 (run 49063831075, head 1e8b998d, E2E Windows): `uat-failure.spec.ts:27` hit its 60 s timeout
  at the poll on lines 96–100. The websocket trace shows no events for about 47 s after the test's `commitOnBranch`;
  main.log has no errors. It had passed in the 39 earlier Windows runs checked.
- Suspects: the work watcher missing a ref change made from a side worktree (work-watch-targets.ts), or a stalled
  scan (uat-service.ts observe → needsTester).
- Cause: neither suspect. The trace shows a work list at 10.22 s, with the fix's Done, while the test's side worktree
  still existed, so the watch heard the commit. The Tester's start (`record`) wrote "writing" with `writeFeature`, which
  leaves an uncommitted edit wherever the branch is checked out: here, the side worktree. The test's
  `worktree remove --force` threw it away, the Tester's mark_affected was refused because the branch still said "sent",
  and later scans said nothing new, so no start was tried again.
- Fix: every UAT write is now committed with `commitFeature`. A start that couldn't be committed in a checkout is tried
  again once the branch's checkout changes (the checkout is part of what the UAT service watches). Watch design is
  unchanged, so no ADR.
- PR #146 review: a refused start now shows in the Inbox with git's reason and Try again (the user's call), also when
  the "didn't start" commit is refused and the card is left at `writing`. While the feature stays at the checkout that
  refused, the start isn't tried again on its own: each refused try wrote and restored the card there, which started
  the next try without end. The removal test is now backed by a deterministic one that detaches the checkout's HEAD.
- PR #146 re-review: git's reason shows apart, as its last lines. Try again and the scan share one rule: a feature that
  needs a Tester, or says `writing` with no Tester chat on it, which a restart now starts. The Tester's save clears the
  item, and a new commit where the start was refused is tried without a click.
- PR #146 second re-review: a Tester chat counts only for the start its card last recorded, so an earlier run's Tester
  doesn't block Try again; the rule is applied in the card lane; UAT waits for the saved chats before its first scan;
  the Inbox's sentence is true of both refusals.
