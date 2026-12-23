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
branch: claude/bug-93-nested-repos-deleted
pr: "182"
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

- [x] Merging a story whose folder holds another worktree, or a repository of its own (`git init` or `git clone`),
      doesn't delete the work in it
- [x] The user is told what stayed and why, with the path of the nested worktree or repository
- [x] A regression test with real git fails before the fix
- [x] Abandoning a story says which work in repositories and worktrees inside its folder will be lost, and asks again
      if that changed

## Tasks

- [x] Look for repositories and worktrees in the whole folder, ignored folders included, and for work only they have
- [x] Do it in the one shared removal, right before it
- [x] Add it to Abandon's warning and to the token the user confirms
- [x] Keep a nested repository's own settings from running a program, and its files from being written
- [x] Measure it on a tree of more than 30,000 files

## Notes

- **What counts as work:** files changed or untracked; stashes; commits that no remote has, as last fetched; for a
  worktree of a repository that stays, commits on its detached HEAD that no branch or tag there has. One git can't
  answer for counts too. So does a clean `git clone --bare`: it doesn't record what came from its remote.
- **What doesn't:** the files a nested repository ignores, the same as the story's own. They go with the folder.
  Files marked `assume-unchanged` or `skip-worktree` there aren't seen either, since git doesn't report them.
- **Temporary checkouts aren't protected:** Featra makes them for itself in the temp folder, only the project's
  commands write there, and test fixtures leave repositories in them. A story's start that is taken back is protected.
- **Gap that stays:** work made after the look and before git deletes it (a moment, longer in a big folder) is lost.
- **Cost:** 0.3 to 0.45 s for 38,403 files in 10,202 folders, on Windows with a warm disk cache; ten clean clones in it
  add about 0.8 s. The server's event loop stopped for 2 ms at most while looking, 30 ms while asking the clones.
- The review of PR #181 confirmed it. It was there before that PR.
- Reproduced in that review with the real `removeStory`, no hold needed. The story had an ignored `.claude/` with a
  nested worktree holding an uncommitted `wip.txt`, and a `git init` repository holding a file. `git status` was empty,
  the result was `{remains: [], removed: true}`, and both were gone. The nested worktree's branch and its registration,
  now prunable, stayed.
- Cause: `removeStory` in `packages/server/src/merge-git.ts` looks for uncommitted changes with `git status`,
  which leaves out ignored folders, then `git worktree remove --force` deletes the whole folder.
- Check the other removals too: they share `removeWorktree` (`packages/server/src/worktree-remove.ts`). An abandon warns
  only of the files `git status` lists.
