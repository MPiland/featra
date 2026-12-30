---
id: BUG-126
type: bug
title: A story waits in silence while its feature's folder is missing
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
created: 2026-12-28T20:00:00Z
history:
  - at: 2026-12-28T20:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-30T16:40:39Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-30T16:40:39Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Low priority.** Auto-merge is on and a story is ready to merge, but its feature's own folder has been deleted. The story
isn't merged, and nothing says why: the Dev Lead gets no notice and the log no line. It merges by itself once the folder is
back, or once git has forgotten it.

To reproduce, with a story that can merge on its own:

1. Check out its feature's branch in a folder of its own.
2. Delete that folder.
3. Let the story become ready to merge, with auto-merge on.

## Acceptance criteria

- [x] The Dev Lead is told once that the story waits, and that its feature's folder is missing
- [x] The story merges by itself once the folder is back
- [x] A story that did merge while the folder went missing isn't said to be not merged
- [x] A regression test fails before the fix

## Tasks

## Notes

- Found by the review of PR #200 and split from BUG-125.
- Cause: with the folder gone, the feature's card isn't in the scan, so auto-merge doesn't pick the story.
- Picking such a story and saying that it waits was tried, and isn't enough: a story that did merge while the folder went
  missing is then also reported as "not merged". The scan can't tell the two apart, so the pull request has to be asked first.
- The criteria are proved by `feature-folder-away-merge.test.ts`, with GitHub and without. The test that the Dev Lead is told
  failed before the fix. Auto-merge now tries a story whose feature's folder is missing, and asks for its PR before it says
  that it waits.
- The review of PR #207 added two rules: the feature must be active as last committed on its branch, and a story merged on
  GitHub is told of once, also over restarts, and not as merged on its own.
