---
id: BUG-104
type: bug
title: "A story's PR merged into another branch counts as merged into its feature"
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
created: 2026-12-26T19:18:00Z
history:
  - at: 2026-12-26T19:18:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---
## Description

A story's pull request can be merged on GitHub into a branch other than its feature's, when someone changed the PR's
base. Featra then records the story as merged into its feature, which doesn't have its commits.

## Acceptance criteria

- [ ] A story whose PR was merged into another branch isn't recorded as merged into its feature
- [ ] The user is told what happened to it
- [ ] Its folder and branches stay
- [ ] A test with real git fails before the fix

## Notes

- Found by the review of PR #187 (BUG-94, BUG-100) and reproduced; it was so before that PR. With the PR's base changed to
  `main`, the card recorded a merge into `feature/1-prs`. The branches stayed, as their commits weren't merged there.
- `merged` in `packages/server/src/merged-outside.ts` settles into the feature's branch and doesn't check the PR's base.
