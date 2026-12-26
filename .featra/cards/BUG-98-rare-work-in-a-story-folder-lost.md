---
id: BUG-98
type: bug
title: Rare work inside a story's folder is still deleted with it
status: New
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-98-rare-lost-work
pr: "184"
created: 2026-12-26T04:04:11Z
history:
  - at: 2026-12-26T04:04:11Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

After BUG-93, removing a story's folder still loses work in a few rare cases, and nothing says so. The second review of
PR #182 found them with real git.

## Acceptance criteria

- [x] Changes git put aside in the story's own unfinished rebase or merge keep its folder after a merge, and Abandon lists them before it is confirmed
- [x] A clean repository in the folder stays while a worktree of it is somewhere else, and that is said
- [x] A clone of a folder that is gone, whose URL was changed since, keeps its folder unless its last fetch shows that the new remote has its commits
- [x] A remote that stays doesn't vouch for what a remote that is gone wrote under the same refs
- [x] `GIT_CONFIG` in Featra's environment doesn't let a nested repository's filter run
- [x] Ordinary clones, submodules and worktrees with nothing of their own still go with the folder
- [x] A regression test with real git fails before the fix for each

## Tasks

- [x] Fix the five cases
- [x] Add a test for each guard of BUG-93 that nothing failed without
- [x] Bring the walk through the folders under the look's time limit
- [x] Split `nested-places.ts`, which is over 300 lines

## Notes

- **The story's own unfinished rebase or merge** is looked for like a nested one, right before every removal. Merge keeps
  the folder and both branches and names "the story itself". Abandon lists it, and asks again when it changed.
- **Can a story in the middle of one be merged?** As before. After `git merge --autostash --no-commit`, or a rebase left
  unfinished by `git checkout <branch>`, the story is on its branch with nothing uncommitted, so its commits merge. In the
  middle of a rebase git lists the worktree on no branch, and Merge is refused with "STORY-1 has no folder of its own to
  merge." Refusing both by name would be a product choice.
- **A worktree somewhere else** counts when its folder is there, or when it is gone but locked, as on a drive that isn't
  plugged in. One that is simply gone doesn't.
- **What is believed of a clone** now also needs the folder or URL in the clone's own log to stay. A clone from the network
  goes as before, also when its URL was changed.
- **Gaps that stay:** a repository made with `git init` and a remote, or one that keeps no log, whose URL was changed
  without a fetch since. A repository elsewhere that borrows a nested one's commits (`git clone --shared` of it), or a
  checkout elsewhere whose `--separate-git-dir` is in the folder.
- **Seen, not changed here:** abandoning a story in the middle of a rebase deletes its branch, but leaves its folder and
  doesn't say so. The files in it aren't lost.
- **Seen, not changed here:** a junction in the folder to somewhere outside makes git leave the folder behind on Windows.
  The note says that it is still there. What the junction points to isn't touched.
- **Every guard was undone on its own** (19 changes to the code), and a test failed each time.
