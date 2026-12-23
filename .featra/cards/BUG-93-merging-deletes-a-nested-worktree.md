---
id: BUG-93
type: bug
title: "Merging a story deletes a worktree nested in its folder, uncommitted work included"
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
created: 2026-12-23T07:00:00Z
history:
  - at: 2026-12-23T07:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---
## Description

High priority: work is lost with no warning.

When a story's folder has another git worktree inside it, in a folder git ignores (such as `.claude/worktrees/x`),
merging the story deletes that worktree with everything in it. Its uncommitted changes are gone, and nothing says so.

## Acceptance criteria

- [ ] Merging a story whose folder holds another worktree doesn't delete that worktree's uncommitted work
- [ ] The user is told what stayed and why, with the nested worktree's path
- [ ] A regression test with real git fails before the fix

## Notes

- The review of PR #181 confirmed it. It was there before that PR.
- By reading, not run: `removeStory` in `packages/server/src/merge-git.ts` looks for uncommitted changes with
  `git status`, which leaves out ignored folders, then `git worktree remove --force` deletes the whole folder.
- Check the other removals too: they share `removeWorktree` (`packages/server/src/worktree-remove.ts`). An abandon warns
  only of the files `git status` lists.
- A nested repository made with `git init` or `git clone` in an ignored folder is probably lost the same way. Not run.
