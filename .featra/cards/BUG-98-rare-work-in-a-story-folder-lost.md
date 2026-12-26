---
id: BUG-98
type: bug
title: Rare work inside a story's folder is still deleted with it
status: Done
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
  - at: 2026-12-26T14:45:19Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-26T14:45:19Z
    field: status
    from: New
    to: Done
    by: user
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
- [x] Merge is refused while the story's folder has an unfinished merge or update, and says so: by hand, by the Dev Lead's tool and on its own, locally and through GitHub
- [x] Nothing is merged, pushed or removed by that refusal, and the story merges on its own once the work is finished or cancelled
- [x] When Featra can't read whether something is unfinished, Merge is refused and says so
- [x] Abandoning a story in the middle of a rebase lists what its folder has, and removes the folder once confirmed
- [x] A worktree elsewhere that can't be read, so nobody knows that it is gone, keeps the folder with its repository
- [x] A regression test with real git fails before the fix for each

## Tasks

- [x] Fix the five cases
- [x] Add a test for each guard of BUG-93 that nothing failed without
- [x] Bring the walk through the folders under the look's time limit
- [x] Split `nested-places.ts`, which is over 300 lines
- [x] Refuse Merge while the story's folder isn't finished, and let auto-merge look again
- [x] Add the tests that the review found missing for six guards
- [x] Find the folder a rebase took off its branch, for Merge and Abandon

## Notes

- **The story's own unfinished rebase or merge** is looked for like a nested one, right before every removal. Merge keeps
  the folder and both branches and names "the story itself". Abandon lists it, and asks again when it changed.
- **Can a story in the middle of one be merged?** No: the user decided on 2026-12-26 that Merge is refused and says why,
  "STORY-1 has an unfinished merge or update. Finish it first." That is a rebase, merge, cherry-pick, revert or `git am`
  in the story's own folder. A bisect is refused too, in its own words. "STORY-1 has no folder of its own to merge." stays
  for a story that really has none.
- **Auto-merge** waits: it tries again on a timer and when a session goes idle, since cancelling a merge changes no file
  that Featra watches. The Dev Lead is told why once for each reason and commit. Nothing is recorded on the card.
- **Removal keeps the folder for all of these but a bisect,** also a merge, cherry-pick or revert with no file changed.
  Little would be lost there, but Merge refuses them, so a removal only meets one that somebody has just begun.
- **The check before the removal stays:** a turn can begin a merge after Merge looked.
- **A worktree somewhere else** counts when its folder is there, or when it is gone but locked, as on a drive that isn't
  plugged in. One that is simply gone doesn't. One that can't be read counts, since
  that doesn't say it is gone.
- **What is believed of a clone** now also needs the folder or URL in the clone's own log to stay. A clone from the network
  goes as before, also when its URL was changed.
- **Gaps that stay:** a repository made with `git init` and a remote, or one that keeps no log, whose URL was changed
  without a fetch since. A repository elsewhere that borrows a nested one's commits (`git clone --shared` of it), or a
  checkout elsewhere whose `--separate-git-dir` is in the folder.
- **Abandoning in the middle of a rebase** deleted the branch and left the folder, unsaid. Its files, its unfinished work
  and the commits made there are now in the warning, and the folder goes once that is confirmed. A commit made there after
  that keeps the folder.
- **A rebase begun in a bisect** names no branch; the bisect does. A bisect begun off every branch doesn't either, so that
  folder is still nobody's: a gap that stays.
- **A feature's own checkout** isn't checked: merging a feature doesn't remove it, and git refuses to move a branch over
  files that are in the way.
- **Seen, not changed here:** a junction in the folder to somewhere outside makes git leave the folder behind on Windows.
  The note says that it is still there. What the junction points to isn't touched.
- **Guards undone on their own:** 19 at first, and a test failed each time. That wasn't every guard: the review found six
  that no test needed. Each has one now, and so does what the review's first finding changed.
- **More gaps that stay:** a worktree elsewhere looks gone while its drive isn't there, or after it was moved by hand, so
  its repository can go. A clone's log expires, after 90 days by default; after that, nothing says where it came from, and
  its refs are believed again when its URL was changed.
