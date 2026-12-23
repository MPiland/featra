---
id: BUG-90
type: bug
title: "Windows: a story's folder and branch stay when its folder is held for a moment"
status: Done
parent: null
order: 0
origin: bug
role: null
agent: null
model: null
reasoning: null
sessions: []
branch: claude/bug-90-held-story-folder
pr: "181"
created: 2026-12-23T01:40:00Z
history:
  - at: 2026-12-23T01:40:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-23T13:52:08Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-23T13:52:08Z
    field: status
    from: New
    to: Done
    by: user
---

## Description

On Windows, when a process uses a story's folder for a moment as Featra removes it, Featra gives up at once. It says the
story's folder and branch are still there, although the hold ended soon after.

`git worktree remove --force` fails with "Permission denied" when a process has the folder as its working folder. By
then git has emptied the folder and dropped its registration. Featra's patient retry (`runPatiently` in `git-run.ts`)
runs the same command again, because `lockHeld` takes a held file to mean that git changed nothing. For
`worktree remove` that is false: the second run says "is not a working tree", which isn't retried.

Found in the review of BUG-87, whose e2e helper had the same cause.

## Acceptance criteria

- [x] A story's folder and its branch are removed when Windows holds the folder briefly
- [x] A hold that lasts is reported truthfully, naming everything that's left, the remote branch included
- [x] After a hold that lasts, the local and remote branches are gone, only what couldn't be deleted is named, and nothing is said to be removed that isn't, whether the folder is inside or outside the repository
- [x] A folder that git refused to remove before deleting anything is left as it is, uncommitted work included
- [x] A regression test with real git and a real hold fails before the fix

## Tasks

- [x] Remove what a refused `worktree remove` left, in one shared place, with a bounded number of tries
- [x] Use it in every place listed below
- [x] Correct `lockHeld`'s comment, and the test that fakes the refusal
- [x] Say in the card's pane what a discarded story left, and keep a merge's notes once its card is read-only

## Notes

- Criterion 3 was "Trying again after a refused removal removes the folder and the local and remote branches". The user
  decided on 2026-12-23 that Featra only says what's left: no later clean-up and no button. The coordinator reworded it.
- The shared place is `packages/server/src/worktree-remove.ts`. Proof: `worktree-remove.test.ts` and
  `story-held-folder.test.ts` (real git, real holds), and `abandon-story.test.tsx` and `merge-story.test.tsx`.
- Review of PR #181: git's removal ran again after "failed to delete", and the tries after it deleted whatever was in the
  folder, so a new worktree, repository or file put there meanwhile was lost. Now only what git left goes, while it is
  as git left it (`leftovers.ts`). Proof: `worktree-remove-kept.test.ts`. E2E (Windows) runs these server tests too, and
  `discard-locked-story.spec.ts` proves the discard's note in the real app.
- Gaps of milliseconds that stay: a file rewritten between Featra's last look at it and its deletion; one with old dates
  moved in between git's failure and Featra's listing; and a listed folder moved away and replaced by a junction to it,
  which loses the moved file. What someone adds while git's own removal still runs is git's to delete.
- A file with several hard links, as pnpm makes them, that is rewritten in place during the hold with the same size and
  its date put back isn't noticed. One with a single link is.
- The 2 seconds bound when tries begin, not a large deletion: 30,000 leftover files took about 9 s.
- A program that writes by file name in the folder during the hold makes Featra stop, so everything git hadn't deleted
  stays. That is the safe side, and accepted.
- Limits: opening another card while a story is being discarded or merged loses what stayed, as no existing place could
  show it. A story merged on GitHub outside Featra says what stayed only in the log, as before (BUG-94). A start whose
  folder has a leftover file in it is refused, as before, in git's own words ("already exists"); an empty leftover is
  reused. A worktree nested in the story's folder goes with it, as before (BUG-93).
- The notes below are from before the fix.
- Reproduction, with the real `createMergeGit().removeStory` and git 2.55 on Windows 11: add a worktree `story` on its
  own branch, start a process with that folder as its working folder that exits after 0.7 s, then call `removeStory`.
  - It gave up after about 0.4 s: `removed: false`, "The story's folder … is still there." and "The branch story is
    still there."
  - The folder was still there and git no longer listed it. The branch was still there.
  - Called again once the process had exited, with the folder outside the repository, it threw "git status failed:
    fatal: not a git repository", because `removeStory` first looks for uncommitted changes in a folder that is no
    longer a worktree.
  - With the folder inside the repository, as `.claude/worktrees/` is, it didn't throw. It said the folder and branch
    were still there each time, because `git status` in the emptied folder answers for the main checkout.
- By reading, not run: `merge-settle.ts:123` says nothing is left once the story has no worktree, so settling again
  hides a folder and branch that stayed. It deletes the remote branch only once the folder is gone, so that stays too,
  and nothing says so.
- Places, all in `packages/server/src`:
  - `merge-git.ts:187`: `removeStory`, through `removeFolder` (line 166).
  - `story-abandon.ts:156`: `removeBranches`. It returns before it deletes the branches.
  - `story-spawn.ts:161`: `rollback` of a story that couldn't start. The folder stays.
  - `temp-checkout.ts:94`: `removeCheckout`. An `rm` after it mostly covers this, but it doesn't retry a held folder.
- `story-merge-local.test.ts`, "removes a worktree that Windows still holds for a moment", passes today because its fake
  refusal leaves the worktree whole. Real git doesn't do that.
- When both the folder and `.git/worktrees/<id>` are held, git empties both and leaves both. So whether both exist
  doesn't say if anything was deleted; ask git whether the folder is still a worktree (`apps/desktop/e2e/side-worktree.ts`).
- Don't copy that helper's check as it is: it takes any git failure to mean that git deleted something. In the product
  that could delete uncommitted work, so remove what's left only when git's own error says "failed to delete".
