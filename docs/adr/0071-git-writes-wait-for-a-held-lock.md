# 0071 — Every git write Featra makes waits briefly for a held lock, and says "Git is busy" if it stays

Date: 2026-12-20 · Status: proposed

## Context

Git doesn't wait for a lock. Another process holding `index.lock` or a ref's lock (`git status` in an editor, the
user's own git, an IDE's) makes a git write fail at once. BUG-31 made Approve wait, with its own backoff and a strict
rule; PR #140 made `place`'s publish wait, with another loop and a loose rule; every other write ran once (BUG-34).
A merge that stayed locked was told to the user as local changes to commit or stash.

## Decision

Developer decisions, BUG-34, and its review:

- **One helper, one schedule.** `runPatiently` (server `git-run.ts`) runs git once, then again after each of
  `LOCK_WAITS`, 20 waits of 100 ms (about 2 s), while `lockHeld` says another process holds what it needs. `moveRefs`
  (ADR 0066), which every ref or worktree write goes through, runs it, and so do the index writes of discarding a copy.
  The first run is as before, so a free git is no slower.
- **What counts is git's own words.** A held lock is a lock file quoted by its full path, as git names it in every
  language ("Unable to create '/repo/.git/index.lock': File exists"); a file a merge lists is relative, so it doesn't
  count. A file Windows still holds is the system's reason ending git's line ("Device or resource busy", "Directory not
  empty", "Permission denied", "… being used by another process"). "Invalid argument" isn't one: on Windows it is also
  a bad file name, which no wait mends. A word in a path or a file list doesn't count; a ref that moved ("but
  expected", "reference already exists") never does. A command that reaches a remote doesn't count "Permission
  denied".
- **A worktree half made is waited for too** (BUG-108). While a git makes or removes a worktree, one file of its
  registration in `.git/worktrees` can be empty (`commondir`) or go away (`locked`) as another git reads it. That git
  then fails as a whole: `git worktree list`, and each write that looks for a branch's checkout. `runPatiently` runs it
  again on the same schedule (`halfRegistered`: git names that file, and the system's reason ends the line; in some
  languages words of git's own come between the two), and every list Featra reads goes through `listWorktrees`. One that
  stays half made is broken, not busy, so it is said in git's own words, not as `GIT_BUSY`. A command whose hook's own
  git may have said it isn't run again. Nor may a command change something before it reads the registrations: starting a
  story makes the branch on its own, then the worktree, as `git worktree add -b` can't run a second time.
- **A project that can't be read isn't one without the card** (BUG-115). `WorkWatches.read` throws the scan's own error
  (`ProjectUnread`), and every action on a card decides on it, so a registration that stays broken is never said as a card
  that is gone. The scan after a write stays `scan`, which logs a failure and changes no answer: the action is done.
  What an action did before a later read was refused is said first, then why (`havingDone`).
- **No second run of a hook that ran before the write.** A command that runs a hook before it writes (`commit`, `am`,
  `rebase`, `cherry-pick`, `revert`, a merge that isn't `--ff-only`) keeps BUG-31's `lockedOut`: exit 128 with the lock
  on the first line. A `worktree add` isn't run again once its worktree is there (its `.git` written), since its
  post-checkout hook has run; a story's start takes back a worktree git made before its hook failed. Other writes
  (`update-ref`, `branch -D`) have their stderr read whole, a reference-transaction hook's output included: such a hook
  that prints a held lock in git's form is run again with the write, as git itself would be.
- **A `worktree remove` isn't undone by failing** (BUG-90). It fails on a held file after it deleted the others and
  dropped the registration. Run again, it says "is not a working tree", or removes a worktree someone made at that path
  since. So once git's own error says "failed to delete", it is never run again (`lockHeld`); a refusal before that
  still waits. `removeWorktree` (`worktree-remove.ts`), which every removal goes through, then deletes what git left. It
  begins tries for about 2 seconds from git's refusal and finishes the one it is in, so a large folder takes longer. It
  does so once git no longer lists the folder as a worktree, or lists it only because its registration was held too. It
  lists what git left once, deletes only entries that are as they were listed, and stops at anything new, changed, or a
  `.git` that isn't that worktree's own (`leftovers.ts`, which names the gaps that stay).
- **The message.** A lock still held after the waits is said as `GIT_BUSY`, "Git is busy. Try again in a moment.":
  `mustMove` throws `GitBusy`, and `place` throws `BranchBusy`, an `ApiError` (so an auto-merge tries again later).
  Git's own words go to the log (`ApiError.detail`). A lock git may not create ("Permission denied") is waited for but
  said in git's words, since it may be no one's to write; `place` throws it too, never "local changes in the way".
- **Soft paths stay soft.** Where a branch that can't take a write already had a later try, a lock that outlasts the
  wait is one more such moment (`busyAs`): the Done card after a PR merged on GitHub (story or feature) is settled later,
  and a bug's checks record is tried again, then answers false.

## Consequences

- One rule to change when git's messages do; `own-commits-sites.test.ts` already keeps every ref write in `moveRefs`.
- A user action against a lock that never clears takes about 2 s longer to fail, then says so in one line.
- The file-held reasons are English (the system's), so a translated one is run once, as before.
- Rejected: a wrapper per call site (the list drifts), the two old schedules side by side, and matching words anywhere
  in git's output (a path like `BusySpinner.tsx` made a refused merge "busy").
