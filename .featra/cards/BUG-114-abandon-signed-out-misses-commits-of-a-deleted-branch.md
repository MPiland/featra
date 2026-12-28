---
id: BUG-114
type: bug
title: Abandon while signed out doesn't warn of commits lost with a deleted branch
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
created: 2026-12-27T20:50:00Z
history:
  - at: 2026-12-27T20:50:00Z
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

**Medium priority.** Someone merged a story's pull request into another branch than its feature's, and that branch was
deleted on GitHub since. Abandoning the story while signed out of GitHub, or without the GitHub CLI, doesn't warn that its
commits would be lost: an old copy of the deleted branch on this computer counts as having them.

## Acceptance criteria

- [x] While signed out, the warning lists the story's commits when the branch that had them is gone from GitHub
- [x] It lists them too when Featra can't ask GitHub which branches it has
- [x] It doesn't list them while GitHub still has that branch with them
- [x] A regression test with real git fails before the fix

## Tasks

## Notes

- **Where:** `prOf` in `packages/server/src/story-abandon.ts` can't read the PR then, so the branch it went into wasn't
  known, and `unpushed` in `abandon-git.ts` counted every copy of a remote's branch. Found in the review of PR #195.
- **Fixed:** when that branch isn't known, Featra fetches each remote and asks which branches it still has; only those
  count (ADR 0035). Before the fix, 3 of the first 4 tests in `abandon-signed-out.test.ts` failed; the fourth is the control.
- From the review of PR #197, each with a test that failed first: both questions to the remote have a time limit of a
  minute and never ask the user to sign in, and commits that are on the project's main branch here aren't listed as lost.
- **Limits:** the warning can take longer then, as it fetches the whole remote. If that fails, commits that are safe on
  GitHub can be listed too. The read of the story's own branch on GitHub, which every Abandon makes, has no
  time limit yet, nor has the fetch of the branch its PR goes into when that is known.
