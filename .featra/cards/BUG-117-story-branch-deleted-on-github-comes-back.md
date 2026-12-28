---
id: BUG-117
type: bug
title: "A story's own deleted branch comes back on GitHub with its next commits"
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
created: 2026-12-28T06:00:00Z
history:
  - at: 2026-12-28T06:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Low priority.** BUG-109 stopped Featra from sending back a feature's branch that the user deleted on GitHub. A story's
own branch still comes back: when a story with a PR has new commits, Featra sends its branch again without a click, also
when someone deleted that branch on GitHub.

## Acceptance criteria

- [ ] A story's branch that was deleted on GitHub isn't sent again without a click when the story gets new commits
- [ ] The story's card says so, and what to do
- [ ] A regression test fails before the fix

## Notes

- **Where:** `pushAgain` in `packages/server/src/story-pr-push.ts` calls `pushStory` without `keepGone`.
- Found by the review of PR #198. The other thing it left, a failed approve that named only the first card it couldn't
  put back, was fixed there with BUG-106.
