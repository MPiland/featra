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

**High priority.** Someone can change a feature's pull request on GitHub so that it goes into another branch than the
project's main one. Featra doesn't look at that. It can merge the pull request there, or take one merged there as the
feature's merge, and record the feature as accepted and Done though main doesn't have its work.

## Acceptance criteria

- [ ] Merge, Approve and the merge after UAT don't merge a feature's PR that goes into another branch, and say to change
      its base back
- [ ] A feature whose PR was merged into another branch stays not Done, and its card and the Inbox say where it went
- [ ] Its card offers Create PR then; the click opens a new one into main that replaces the old one, and Featra never
      opens it by itself
- [ ] An Accept already given stays, and the feature becomes Done once main has the work, however it got there
- [ ] A regression test with real git fails before the fix

## Tasks

- [x] Reproduce it, for an open PR and for a merged one
- [ ] Tests against the real code

## Notes

- **Where:** `mergeOnGithub` in `packages/server/src/feature-merge.ts` reads the PR's state and head, not its base; the
  reads in `feature-refresh.ts` may do the same. BUG-104 fixed this for stories (`landed` in `story-merge.ts`,
  `merged-elsewhere.ts`).
- Found in the code while fixing BUG-104 (PR #195), then reproduced with the real feature end and real git, only GitHub
  and the clock faked. The PR's base is `release/1`. In each case the card on the local main says Done, and neither the
  local main nor GitHub's has the feature's work:
  - **Merge to main, PR open:** Featra merges the PR into `release/1` itself and answers as if it went into main.
  - **Approve, PR open:** the same, with the user's Accept in the Done card.
  - **Accepted, PR merged on GitHub into `release/1`:** the next read makes the feature Done, with no click.
  - **Not accepted, PR merged there:** nothing until Approve, which then makes it Done.
- A feature accepted at UAT merges by itself through the same code, so it can happen there with no click too. That case
  is from reading the code.
- **The user chose** a new PR to main once the PR was merged elsewhere (decisions.md, 2026-12-27).
- Fix it in its own PR after #195, sharing the base checks made there for stories. The reproduction becomes the
  regression tests, with one for a feature accepted at UAT.
