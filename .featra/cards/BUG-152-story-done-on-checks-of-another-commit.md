---
id: BUG-152
type: bug
title: A story becomes Done on checks of another commit than the merged one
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
created: 2026-12-31T12:00:00Z
history:
  - at: 2026-12-31T12:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-31T20:55:15Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-31T20:55:15Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

A story's pull request is merged on GitHub. When Featra settles that merge, the story takes the Verified on its card
into the feature, also when those checks passed on another commit. The feature then has a story that is Verified and
Done for work that didn't pass, or that nothing checked. There are two ways to get there:

- The checks passed in the story's folder on a fix that was made after the merge, so the feature doesn't have the fix.
- The story was already Done, and more commits were sent and merged after its checks passed.

Main has it too: both ways give the same wrong Done there.

## Acceptance criteria

- [x] A pass of another commit than the merged one doesn't make the story Verified or Done in its feature
- [x] The card says so, and the user can mark the story done anyway
- [x] A story whose merged commit passed its checks stays Done after a merge, squash or rebase, whether the checks ran on this computer or in CI, and whether Featra or someone on GitHub merged it
- [x] A regression test fails before the fix

## Tasks

## Notes

- Found while fixing BUG-145, which has the rule for what counts (ADR 0076).
- Cards of older versions that don't say which commit was checked keep their Verified.
