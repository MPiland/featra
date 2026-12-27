---
id: BUG-113
type: bug
title: "A feature's PR into another branch counts as merged into main"
status: New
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
created: 2026-12-27T16:46:38Z
history:
  - at: 2026-12-27T16:46:38Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Medium priority.** Someone can change a feature's pull request on GitHub so that it goes into another branch than the
project's main one. Featra doesn't look at that. It can merge the pull request there, or take one merged there as the
feature's merge, and show the feature as Done though main doesn't have its work.

## Acceptance criteria

- [ ] Merge and Approve don't merge a feature's PR that goes into another branch, and say to change its base back
- [ ] A feature whose PR was merged into another branch isn't recorded as merged, and the user is told where it went
- [ ] A regression test with real git fails before the fix

## Tasks

- [ ] Reproduce it, for an open PR and for a merged one
- [ ] Tests against the real code

## Notes

- **Where:** `mergeOnGithub` in `packages/server/src/feature-merge.ts` reads the PR's state and head, not its base; the
  reads in `feature-refresh.ts` may do the same. BUG-104 fixed this for stories (`landed` in `story-merge.ts`,
  `merged-elsewhere.ts`).
- Found in the code while fixing BUG-104 (PR #195). Not reproduced yet.
