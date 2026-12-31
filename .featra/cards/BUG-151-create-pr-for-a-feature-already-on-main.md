---
id: BUG-151
type: bug
title: A feature brought to main by hand still offers Create PR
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
created: 2026-12-30T22:00:00Z
history:
  - at: 2026-12-30T22:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-31T14:49:20Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-31T14:49:20Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** Someone brought a finished feature to main by hand. Its review screen offers Approve, which marks it
Done, and beside it Create PR, though main has all of its commits and a pull request would have nothing in it. Nothing
merges wrongly.

- When GitHub's main has the work, GitHub refuses the pull request, and the card only says "Couldn't open the PR. Git or
  GitHub refused it. To see why, use Help > Troubleshooting > Show Logs."
- When only this computer's main has it, a pull request is useful and opens on GitHub. But the click fails with "FEAT-1
  has no branch.", and the card doesn't get the pull request.

To reproduce:

1. Take a feature with all of its stories done, and without a pull request.
2. Push its branch to main by hand, and pull.
3. Open its review screen and click Create PR.

## Acceptance criteria

- [x] Create PR isn't offered while GitHub's main has all of the feature's commits
- [x] It is offered again once the branch has more, and while only this computer's main has the work
- [x] A click that comes too early says that there is nothing left to merge
- [x] A pull request opened while only this computer's main has the work is put on the card
- [x] A regression test fails before the fix

## Tasks

## Notes

- Found while fixing BUG-139.
- Tests: `feature-by-hand-no-pr.test.ts`.
