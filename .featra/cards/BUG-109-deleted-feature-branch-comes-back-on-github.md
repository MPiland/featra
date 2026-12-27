---
id: BUG-109
type: bug
title: "A feature branch the user deleted on GitHub comes back without a click"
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
created: 2026-12-26T23:34:18Z
history:
  - at: 2026-12-26T23:34:18Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Low priority.** A story's PR needs its feature's branch on GitHub, so Featra pushes that branch when it isn't there.
It does so too when the user deleted the branch on GitHub, and with story PRs opening by themselves nobody clicked.

## Acceptance criteria

- [ ] A feature branch that was on GitHub and was deleted there isn't pushed again without a click
- [ ] The story's card says that its feature's branch is gone from GitHub, and Create PR still opens the PR
- [ ] A feature branch that was never on GitHub is still pushed for the feature's first story PR
- [ ] A regression test fails before the fix

## Tasks

- [ ] Tell a branch never pushed from one deleted since
- [ ] Tests against the real code

## Notes

- **Where:** `pushStory` in `packages/server/src/github-prs.ts` pushes the base whenever `ls-remote` doesn't list it.
- Found by the review of BUG-97 (PR #191).