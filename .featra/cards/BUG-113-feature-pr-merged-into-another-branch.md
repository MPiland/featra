---
id: BUG-113
type: bug
title: A feature's PR into another branch counts as merged into main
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
created: 2026-12-27T16:46:38Z
history:
  - at: 2026-12-27T16:46:38Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-28T06:44:33Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-28T06:44:33Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**High priority.** Someone can change a feature's pull request on GitHub so that it goes into another branch than the
project's main one. Featra doesn't look at that. It can merge the pull request there, or take one merged there as the
feature's merge, and record the feature as accepted and Done though main doesn't have its work.

## Acceptance criteria

- [x] Merge, Approve and the merge after UAT don't merge a feature's PR that goes into another branch, and say to change its base back
- [x] A feature whose PR was merged into another branch stays not Done, and its card and the Inbox say where it went
- [x] Its card offers Create PR then; the click opens a new one into main that replaces the old one, and Featra never opens it by itself
- [x] An Accept already given stays, and the feature becomes Done once main has the work, however it got there
- [x] A regression test with real git fails before the fix

## Tasks

- [x] Reproduce it, for an open PR and for a merged one
- [x] Tests against the real code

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

**Fixed:**

- Every read of a feature's PR is judged against the project's main branch (`feature-landing.ts`), with the check BUG-104
  made for stories (`whereWent` in `merged-elsewhere.ts`). The rules are in ADR 0037.
- Before the fix, 16 of the first 18 tests in `feature-pr-elsewhere.test.ts` failed; the other two are controls. They cover
  an open and a merged PR, UAT, a restart, and a base changed while Featra merges.
- The journey with the card and the Inbox is in `approve-feature.spec.ts`. Only CI runs it.
- A Done bug's checks also took a feature's PR merged into any branch as merged. They now look at the branch
  (`bug-plan.ts`). Nothing else that uses "merged" for a feature went by the PR alone.
- Found in review of PR #195 and fixed here, for stories and features: with a GitHub merge queue, `gh pr merge` succeeds
  once the PR is queued, and Featra took it as merged. It now needs GitHub to say merged, or the work in the branch
  (`story-merge-queue.test.ts`, `feature-merge-queue.test.ts`). The queue is faked in the tests; it hasn't been tried on GitHub.
- Also from that review: the Dev Lead was given the user's next step for a story's PR in the wrong branch. It is now told to
  ask the user (`merge-agent-words.test.ts`). A feature's own messages don't reach the Dev Lead.
- From the review of PR #197, each with a test that failed first (`feature-work-in-main.test.ts`,
  `feature-merge-queue.test.ts`):
  - When GitHub took the merge but then answered nothing, Approve committed the Accept to the branch, after what was
    merged, and the feature could never become Done. It now commits nothing then, and the kept Approve settles it.
  - A commit that changes only the feature's own card no longer counts as work main lacks, also for a PR into main. A
    commit with anything else in it still does.
  - The feature is Done too when main got the work by hand: the rest of a PR merged at an earlier commit, or all of it
    after a second PR was closed.
  - Main having a commit here that GitHub's lacks no longer keeps a feature waiting: the two are merged.
  - While a PR waits in GitHub's merge queue, nobody is told to merge main into its branch, and Featra doesn't ask for the
    merge again.
- From the second review of PR #197 (`feature-work-in-main.test.ts`): an Accept committed after GitHub's merge is added to
  main's history without its files. Merged in, it brought back work that was squash-merged and then reverted on GitHub, or
  kept the feature waiting. And when main here and on GitHub conflict, or a local file is in the way, that is what Approve
  and the Dev Lead are told, the Dev Lead once instead of at every read.

**Limits:**

- If main is renamed on GitHub only, a PR into the new name reads as one into another branch: Featra goes by the
  project's own main branch.
- A PR squash-merged with commits this computer doesn't have reads as merged without this computer's latest commits, and
  the feature waits: Featra can't compare what it doesn't have.
- Auto-merge for a story still asks GitHub again while the story's PR is queued.
- Commits are compared, so a squash of the other branch into main isn't seen as the feature's work.
- If a PR leaves GitHub's merge queue without being merged, Featra doesn't say so. Merge to main or Approve can be
  clicked again, and auto-merge asks again by itself.
- For stories (BUG-104): emptying `pr` on a card by hand can let Featra open a second PR after a new commit. When the base
  changed while auto-merge merged it, and the user then opens a new PR at the same commit, auto-merge doesn't go on by
  itself; the user clicks Merge. "Told once" means once each time Featra runs.
