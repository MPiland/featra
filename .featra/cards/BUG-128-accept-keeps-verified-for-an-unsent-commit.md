---
id: BUG-128
type: bug
title: Accept after a restart can keep Verified for a commit CI never saw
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
created: 2026-12-28T22:00:00Z
history:
  - at: 2026-12-28T22:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-29T14:37:25Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-29T14:37:25Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Medium priority.** When a story is accepted, Featra takes its Verified off if the branch has commits its PR doesn't.
After a restart, while GitHub can't be read, the PR's head isn't known, and that counted as "no newer commits". The story
became Done with Verified kept, for work that CI may never have checked.

To reproduce, with a story whose PR is open and whose checks passed in CI:

1. Commit in the story's folder, without the commit reaching GitHub.
2. Make `gh pr view` fail, and restart Featra.
3. Accept the story.

## Acceptance criteria

- [x] Accept with the PR's head unknown never keeps Verified for a commit that CI didn't pass
- [x] A story with nothing unsent keeps Verified in that case and becomes Done, when its card names the commit CI passed
- [x] A story verified before its card named that commit waits in Acceptance, its card says why, and it becomes Done by itself once CI's pass is read, without a second Accept
- [x] A pass from CI doesn't count as a run on this computer when the project's checks move here
- [x] The commit on the card is the one the pass is for, and recording it starts no new checks
- [x] Regression tests fail before the fix

## Tasks

## Notes

- **Where:** `verifiedBehind` in `packages/work-format/src/knowledge-accepted.ts` took a null head as "not behind".
- **Fix:** a pass from CI records the PR's head on the card, as local checks record theirs (ADR 0004, 0032). The PR is read
  again before a new head is recorded, as its checks are asked for after its head. Without a recorded commit, an unknown
  head counts as behind for a story that has a PR.
- Older than PR #201; found by its review.
