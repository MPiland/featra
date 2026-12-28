---
id: BUG-125
type: bug
title: "The Dev Lead is given the command to remove a missing folder after a story merges"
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
created: 2026-12-28T18:00:00Z
history:
  - at: 2026-12-28T18:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Medium priority.** A story merges on GitHub into a feature whose own folder is missing, so Featra can't save the story's
card there. You are told to bring the folder back or, if it's gone for good, to run `git worktree remove`. The Dev Lead was
given the same words, though that command is yours to run: it has git forget the folder, with any work staged in it.

To reproduce, with a story that can merge on GitHub:

1. Check out its feature's branch in a folder of its own.
2. Ask the Dev Lead to merge the story, or turn on auto-merge, and delete that folder while the merge runs.
3. The Dev Lead's notice has the command.

## Acceptance criteria

- [x] After a merge the Dev Lead asked for, the Dev Lead is told that the folder is missing and to ask you, without the command
- [x] The same after a story merged on its own
- [x] You still get the command when you merge the story yourself
- [ ] With auto-merge on, a story that is ready while its feature's folder is already missing doesn't wait in silence

## Tasks

## Notes

- Found by the review of PR #200. The first three criteria are proved by `feature-folder-away-merge.test.ts`.
- The last one is confirmed: with the folder already gone, the feature's card isn't in the scan, so auto-merge doesn't pick
  the story, and neither the Dev Lead nor the log says anything. The story merges once the folder is back or forgotten.
- Picking such a story and saying that it waits was tried, and isn't enough: a story that did merge while the folder went
  missing is then also reported as "not merged". The scan can't tell the two apart, so the pull request has to be asked first.
