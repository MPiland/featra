---
id: BUG-114
type: bug
title: "Abandon while signed out doesn't warn of commits lost with a deleted branch"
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
created: 2026-12-27T20:50:00Z
history:
  - at: 2026-12-27T20:50:00Z
    field: status
    from: null
    to: New
    by: dev-lead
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

## Notes

- **Where:** `prOf` in `packages/server/src/story-abandon.ts` can't read the PR then, so the branch it went into wasn't
  known, and `unpushed` in `abandon-git.ts` counted every copy of a remote's branch. Found in the review of PR #195.
- **Fixed:** when that branch isn't known, Featra fetches each remote and asks which branches it still has; only those
  count (ADR 0035). Before the fix, 3 of the 4 tests in `abandon-signed-out.test.ts` failed; the fourth is the control.
- **Limits:** the warning can take longer then, as it fetches the whole remote. If that fails, commits that are safe on
  GitHub can be listed too.
