---
id: BUG-121
type: bug
title: Accept never reads the commit a story's upstream is at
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
created: 2026-12-28T04:19:35Z
history:
  - at: 2026-12-28T04:19:35Z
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

**Low priority.** When a story is accepted, Featra asks git for the commit its branch's upstream was last pushed at. The
way it asks never works, so Accept always uses the head of the story's PR as last read. The result is right today: the
lookup is dead code.

## Acceptance criteria

- [x] Accept either reads the commit the story's own branch on GitHub was last pushed at, or doesn't ask git for it
- [x] A story whose upstream is its feature's branch keeps its Verified on Accept
- [x] Tests on real git cover both

## Tasks

## Notes

- **Where:** `branchAt` in `packages/server/src/knowledge-accept.ts` reads `refs/heads/<branch>@{upstream}`. Git takes
  only a short branch name before `@{upstream}`: with the full ref, git 2.55 says "no such branch" for a branch that has
  an upstream. `pushed` is then null, and `story-acceptance.ts` falls back to the PR's head.
- **Don't just switch to the short name.** With `branch.autoSetupMerge=always`, a story's branch gets its feature's
  branch as upstream when it is made, and Featra leaves an upstream that is there. Accept would then compare with the
  feature's commit and could wrongly judge Verified as out of date. The upstream counts only when it is the story's own
  branch on the project's GitHub remote.
- Confirmed on real git 2.55: the full ref fails, the short name works, and `autoSetupMerge=always` gives the feature's
  branch.
- **Fix:** Accept no longer asks git. It compares with the commit the story's Verified was recorded for, or without one
  with the head of its PR as last read (ADR 0067, BUG-128).
- Found by the second review of PR #198.
