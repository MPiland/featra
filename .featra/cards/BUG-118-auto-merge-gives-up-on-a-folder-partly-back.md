---
id: BUG-118
type: bug
title: Auto-merge gives up on a story whose folder was only partly back when it tried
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
  - at: 2026-12-28T17:56:11Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-28T17:56:11Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

**Medium priority.** A story's folder was away and is being put back. If Featra reads the project when the folder's `.git`
and `.featra` are there but its source files aren't yet, auto-merge tries the story and is refused, as the story "has
changes not committed yet". That refusal is kept for the story's commit, so auto-merge doesn't try again once the folder
is whole. The story stays unmerged until someone clicks Merge or its branch gets a new commit.

## Acceptance criteria

- [x] Auto-merge merges the story once its folder is whole again, also after a refusal while it was only partly back
- [x] A story with changes that really aren't committed yet is still refused, and the Dev Lead is told once. Except files of its last commit that are missing from its folder: it keeps waiting for those, as Featra can't tell whether they were deleted or are on their way back
- [x] When the same files stay missing for several tries, the story's card says which, also without a Dev Lead's chat. That goes at the next try once they are back, at a new checked commit, or when the story merges
- [x] A regression test fails before the fix

## Tasks

## Notes

- Fix: a folder without files of the story's last commit makes the merge wait and try again, and isn't recorded for the
  commit. The message warns against committing that the files are gone, which "Commit them first." invited.
- A merge or rebase left unfinished in the folder (BUG-98) can wait as long, and only the Dev Lead's chat and the log say
  so. That stays: its card would have to be written in the middle of the merge, or can't be, off the story's branch.
- What the card says of missing files goes only at a try. If auto-merge is off, the story is held or its session is
  working when the files come back, it stays until the next try, a new checked commit or the merge.
- Found by the review of PR #196. It was there before that PR.
- BUG-116 made Featra hear the folder come back. This is about what auto-merge does with a refusal it got meanwhile.
