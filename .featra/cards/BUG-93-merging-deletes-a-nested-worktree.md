---
id: BUG-93
type: bug
title: Merging a story deletes a worktree nested in its folder, uncommitted work included
status: Done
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
  - at: 2026-12-26T03:46:55Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-26T03:46:55Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

High priority: work is lost with no warning.

When a story's folder has another git worktree or repository inside it, in a folder git ignores (such as
`.claude/worktrees/x`), merging the story deletes it with everything in it. Its uncommitted changes are gone, and
nothing says so.

## Acceptance criteria

- [x] Merging a story whose folder holds another worktree, or a repository of its own (`git init` or `git clone`), doesn't delete the work in it
- [x] The user is told what stayed and why, with the path of the nested worktree or repository
- [x] A regression test with real git fails before the fix
- [x] Abandoning a story says which work in repositories and worktrees inside its folder will be lost, and asks again if that changed

## Tasks

- [x] Look for repositories and worktrees in the whole folder, ignored folders included, and for work only they have
- [x] Do it in the one shared removal, right before it
- [x] Add it to Abandon's warning and to the token the user confirms
- [x] Keep a nested repository's own settings from running a program, and its files from being written
- [x] Measure it on a tree of more than 30,000 files

## Notes

- **The rule:** a repository is clean only when its own records show that a remote has every commit in it. Any doubt
  keeps the folder, since a folder left behind is a nuisance and lost work isn't acceptable.
- **What counts as work:** files changed or untracked; stashes; an unfinished rebase or merge, which can have put changed
  files aside; commits not recorded as received from a remote that stays; for a worktree of a repository that stays,
  commits on its detached HEAD that no branch or tag there has. A worktree somebody locked stays too. So does what git
  can't answer for, or not within 10 seconds, and a file there that git was told not to look at (`assume-unchanged`,
  `skip-worktree`).
- **What is believed:** the remote's branches under `refs/remotes/`, the commit and tags a clone wrote when it was made,
  and the last fetch, and only when that remote is on the network or in a folder that stays. Branches, tags and a mirror's
  refs aren't believed, since the user writes them too.
- **Clean ones that stay all the same:** a mirror or bare clone whose refs aren't under `refs/remotes/`. SwiftPM keeps its
  packages so, with checkouts that have only the mirror as their remote, so a story whose folder has a `.build` made by
  SwiftPM keeps its folder. No narrow exception could be shown to be safe: a commit pushed only to a mirror looks the
  same. A clone fetched with a tag on no branch after it was made can stay too.
- **What goes:** the files a nested repository ignores, the same as the story's own, and commits that only a reflog has
  (after `reset --hard`, or a deleted branch).
- **Temporary checkouts aren't protected:** Featra makes them for itself in the temp folder, only the project's
  commands write there, and test fixtures leave repositories in them. A story's start that is taken back is protected.
- **Gaps that stay:** work made after the look and before git deletes it (a moment, longer in a big folder). A remote that
  lost a commit since the last fetch, or had its URL changed, is still believed, and so is a ref under `refs/remotes/`
  written by hand. A tag made and packed within the second its clone was made passes for the remote's.
- **Cost:** 0.5 to 0.7 s for 40,000 files in 8,000 folders, on Windows with a warm disk cache and other tests running.
  Ten repositories in it add about 0.9 s and forty about 3.9 s, so a folder with a hundred or so can run out of time and
  stay. The server's event loop stopped for 16 ms at most while looking, 46 ms while asking the repositories.
- **Refusals cut off:** a long refusal of Merge or Accept ran past the edge of the story's row, as the merge's note had. The
  same rule wraps it. Stop's, in another element, is BUG-96.
- The review of PR #181 confirmed it. It was there before that PR.
- Reproduced in that review with the real `removeStory`, no hold needed. The story had an ignored `.claude/` with a
  nested worktree holding an uncommitted `wip.txt`, and a `git init` repository holding a file. `git status` was empty,
  the result was `{remains: [], removed: true}`, and both were gone. The nested worktree's branch and its registration,
  now prunable, stayed.
- Cause: `removeStory` in `packages/server/src/merge-git.ts` looks for uncommitted changes with `git status`,
  which leaves out ignored folders, then `git worktree remove --force` deletes the whole folder.
- Check the other removals too: they share `removeWorktree` (`packages/server/src/worktree-remove.ts`). An abandon warns
  only of the files `git status` lists.
