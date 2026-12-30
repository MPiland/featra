---
id: BUG-138
type: bug
title: "A later change on main can turn a removed feature into Done"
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
created: 2026-12-29T20:00:00Z
history:
  - at: 2026-12-29T20:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

**Medium priority.** A feature that was taken out of main can still become Done without its code there. All of these are true:

- Main was fast-forwarded to the feature's branch by hand.
- The feature was taken out again with an ordinary commit, not with a git revert.
- Featra knows of no merged pull request for it, for example with `openFeaturePrs: false`.
- Main then changes a file that the feature had changed too, such as the changelog.

To reproduce, with `openFeaturePrs: false` and a feature that adds its own files and a line in main's `CHANGELOG.md`:

1. Push the feature's branch to main by hand. On main, delete the feature's files and its changelog line, and pull.
2. The card says that main seems to have reverted the feature. Accept it.
3. Add another changelog line on main. The card no longer says it, and the Dev Lead is told to merge main in.
4. Click Create PR, then Merge. The feature is Done, and main has none of its files.

## Acceptance criteria

- [ ] The feature stays open and "seems reverted" after main changes a file that the feature had changed too, also after a
      restart
- [ ] It ends once the feature's work is back on main
- [ ] A healthy feature that was brought to main by hand doesn't become "seems reverted"
- [ ] A regression test fails before the fix

## Tasks

## Notes

- Found by the last review of PR #202 (BUG-124). It is older than that PR.
- Cause: `revert-doubt.ts` needs every file of the feature to be as it was before, and looks only at main's latest commit.
- A fix that worked in the review: look back over main's own commits, the newest first. Stop at one that has the feature's
  work; the feature seems reverted at one that has all of its files as they were before.
