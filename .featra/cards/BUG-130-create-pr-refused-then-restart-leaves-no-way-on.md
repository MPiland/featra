---
id: BUG-130
type: bug
title: After Create PR is refused and Featra restarts, the card offers no new PR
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
created: 2026-12-28T22:00:00Z
history:
  - at: 2026-12-28T22:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-29T17:44:05Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-29T17:44:05Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** When a story's branch was deleted on GitHub, Create PR sends it again and opens a new PR. If the branch
is sent but GitHub refuses the PR, the card still offers Create PR, until Featra restarts. After that the card shows only
a closed PR, with no note and no button, and Create PR says "This story already has a PR."

## Acceptance criteria

- [x] After a restart, the card still says that a new PR is needed and offers Create PR
- [x] A PR that the user closed while its branch was there still gets no offer
- [x] A regression test fails before the fix

## Tasks

## Notes

- After the restart the branch is on GitHub and the PR is closed, which looks like a PR the user closed. That Create PR
  was asked for is only in memory (`asked` in `packages/server/src/story-prs-read.ts`).
- **Ways on that were tried:** delete the branch on GitHub again, or reopen the PR there and restart Featra.
- Found by the review of PR #201, a limit of BUG-117.
- **Fix:** git's config keeps, beside the branch's other settings, which closed PR Create PR was clicked for. It goes once
  that PR is open again, or with the branch.
