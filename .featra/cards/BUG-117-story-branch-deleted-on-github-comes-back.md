---
id: BUG-117
type: bug
title: A story's own deleted branch comes back on GitHub with its next commits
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
created: 2026-12-28T06:00:00Z
history:
  - at: 2026-12-28T06:00:00Z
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

**Low priority.** BUG-109 stopped Featra from sending back a feature's branch that the user deleted on GitHub. A story's
own branch still comes back: when a story with a PR has new commits, Featra sends its branch again without a click, also
when someone deleted that branch on GitHub.

## Acceptance criteria

- [x] A story's branch that was deleted on GitHub isn't sent again without a click when the story gets new commits
- [x] The story's card says so, and what to do
- [x] A regression test fails before the fix

## Tasks

## Notes

- **Where:** `pushAgain` in `packages/server/src/story-pr-push.ts` calls `pushStory` without `keepGone`.
- Found by the review of PR #198. The other thing it left, a failed approve that named only the first card it couldn't
  put back, was fixed there with BUG-106.
- **Decision (the user's):** when the branch is gone and its PR was closed with it, the card offers Create PR. One click
  sends the branch and opens a new PR in place of the closed one. A PR reopened on GitHub meanwhile is taken over. A PR
  closed while its branch is still there gets no offer and no message.
- **Fixed with it:** once a story had a PR, its card never showed why a push to that PR failed. Now it does, and the
  message goes once the PR has the branch's commits, whoever sent them. A closed PR whose branch was
  gone is read again, so one reopened once the branch is back is noticed.
- **After the review:** Merge isn't offered while the closed PR waits for a new one, and a story abandoned and started again
  gets its PR, though its branch has the name of the one that was deleted.
- **Limit:** when Create PR sent the branch but GitHub then refused the PR, Create PR stays offered only until Featra
  restarts. After that the branch is on GitHub and the PR is closed, which looks like a PR the user closed. Fixed since, in BUG-130.
