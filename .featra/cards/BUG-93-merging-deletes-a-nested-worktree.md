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

When a story's folder has another git worktree or repository inside it, in a folder git ignores (such as
`.claude/worktrees/x`), merging the story deletes it with everything in it. Its uncommitted changes are gone, and
nothing says so.

## Acceptance criteria

- [ ] Merging a story whose folder holds another worktree, or a repository of its own (`git init` or `git clone`),
      doesn't delete the work in it
- [ ] The user is told what stayed and why, with the path of the nested worktree or repository
- [ ] A regression test with real git fails before the fix

## Notes

- The review of PR #181 confirmed it. It was there before that PR.
- Reproduced in that review with the real `removeStory`, no hold needed. The story had an ignored `.claude/` with a
  nested worktree holding an uncommitted `wip.txt`, and a `git init` repository holding a file. `git status` was empty,
  the result was `{remains: [], removed: true}`, and both were gone. The nested worktree's branch and its registration,
  now prunable, stayed.
- Cause: `removeStory` in `packages/server/src/merge-git.ts` looks for uncommitted changes with `git status`,
  which leaves out ignored folders, then `git worktree remove --force` deletes the whole folder.
- Check the other removals too: they share `removeWorktree` (`packages/server/src/worktree-remove.ts`). An abandon warns
  only of the files `git status` lists.
