---
id: BUG-118
type: bug
title: "Auto-merge gives up on a story whose folder was only partly back when it tried"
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

**Medium priority.** A story's folder was away and is being put back. If Featra reads the project when the folder's `.git`
and `.featra` are there but its source files aren't yet, auto-merge tries the story and is refused, as the story "has
changes not committed yet". That refusal is kept for the story's commit, so auto-merge doesn't try again once the folder
is whole. The story stays unmerged until someone clicks Merge or its branch gets a new commit.

## Acceptance criteria

- [ ] Auto-merge merges the story once its folder is whole again, also after a refusal while it was only partly back
- [ ] A story with changes that really aren't committed yet is still refused, and the Dev Lead is told once
- [ ] A regression test fails before the fix

## Notes

- Fix: a folder without files of the story's last commit makes the merge wait and try again, and isn't recorded for the
  commit. The message warns against committing that the files are gone, which "Commit them first." invited.
- Found by the review of PR #196. It was there before that PR.
- BUG-116 made Featra hear the folder come back. This is about what auto-merge does with a refusal it got meanwhile.
