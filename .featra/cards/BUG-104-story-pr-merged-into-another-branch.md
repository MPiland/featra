---
id: BUG-104
type: bug
title: A story's PR merged into another branch counts as merged into its feature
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
created: 2026-12-26T19:18:00Z
history:
  - at: 2026-12-26T19:18:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-27T21:42:56Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-27T21:42:56Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

A story's pull request can be merged on GitHub into a branch other than its feature's, when someone changed the PR's
base. Featra then records the story as merged into its feature, which doesn't have its commits.

## Acceptance criteria

- [x] A story whose PR was merged into another branch isn't recorded as merged into its feature
- [x] The user is told what happened to it
- [x] Its folder and branches stay
- [x] A test with real git fails before the fix
- [x] Create PR on the card, on the user's click, opens a PR into the feature, which replaces the old one
- [x] Abandon works, says which commits only the story has, and leaves the branch the PR was merged into alone
- [x] Merge refuses and names that branch until the feature has the work
- [x] Featra never opens the second PR by itself
- [x] Merge and auto-merge don't merge an open PR that goes into another branch, and say to change its base back

## Tasks

## Notes

- Found by the review of PR #187 (BUG-94, BUG-100) and reproduced; it was so before that PR. With the PR's base changed to
  `main`, the card recorded a merge into `feature/1-prs`. The branches stayed, as their commits weren't merged there.
- `merged` in `packages/server/src/merged-outside.ts` settles into the feature's branch and doesn't check the PR's base.
- The user chose what the card offers next (decisions.md, 2026-12-26). The last four criteria are that decision.
- `merged` now asks `merged-elsewhere.ts` whether the feature's branch, here or on GitHub, has the PR's commit. When it
  hasn't, the story stays as it is, and one Inbox item and the card name the branch. Dismiss holds after a restart too.
- Proved on real git by `merged-elsewhere.test.ts` (the PR reads, Merge, Create PR, Abandon, a rebase under way, GitHub's
  branch out of reach), and on the card by `story-pr.test.tsx` and the journey in `card-evidence.spec.ts`.
- The Work row, the board, the feature's page and the card's PR line say "Merged into" and the branch, as a warning with no
  tick, until the story is merged (`story-pr.test.tsx`, `pr-stage.test.ts`).
- An open PR pointed at another branch was merged there by Merge and by auto-merge, and recorded as merged into the
  feature (review of PR #195). Both read the base first now, and the PR again after the merge
  (`merge-retargeted.test.ts`). Auto-merge waits, tells the Dev Lead once, and merges once the base is back.
- When Create PR fails for such a story, the click and the card say why, as for a story with no PR. The old PR on the card
  isn't taken for a new one (`merged-elsewhere.test.ts`).
- Abandon counts the other branch only as GitHub has it now, so commits only a deleted branch had are listed as lost.
- Limits: a squash merge into the feature, whose branch is renamed on GitHub before Featra reads the PR, is taken as merged
  into another branch. A squashed merge into the other branch that reaches the feature later isn't recognised. Once the card says where
  the PR went, work that reaches the feature another way is noticed by Merge, or after a restart. Abandon refuses a story
  that is already done, as before. A feature's own PR into another branch isn't covered: BUG-113.
