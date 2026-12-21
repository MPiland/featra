---
id: BUG-34
type: bug
title: Other git writes fail when git is busy
status: Done
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-34-git-lock-wait
pr: "162"
created: 2026-11-18T22:30:00Z
history:
  - at: 2026-11-18T22:30:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-20T18:00:00Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-21T13:39:19Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-21T13:39:19Z
    field: status
    from: In Progress
    to: Done
    by: user
---

## Description

BUG-31 made Approve wait for a held git lock (`runGitPatiently`). Featra's other git writes still use plain `runGit`,
so they fail at once when another process (an editor, an agent, a test) holds `index.lock` or a ref lock:

- `merge-git.ts` publish (`merge --ff-only`): a lock failure returns `false`, which the caller reports as "busy".
- `repo-git.ts` restore (`git restore --staged --worktree`, `git rm --cached`) when discarding a copy.
- `update-ref` in `abandon-git.ts`, `feature-start.ts`, `story-spawn.ts` and `merge-git.ts`.
- `worktree add` and `worktree remove`.

Found in the Opus review of PR #73.

## Acceptance criteria

- [x] Each git command that writes the index or a ref waits for a held lock, then succeeds once it clears
- [x] A lock that never clears gives a short, accurate message, not a misleading refusal
- [x] Regression tests hold a real lock for each path and fail before the fix

## Tasks

## Notes

Filed by the dev lead; not scheduled yet.

Fixed on `claude/bug-34-git-lock-wait`. Every git that moves a ref or worktree goes through `moveRefs`, which now waits
through `runPatiently` (server `git-run.ts`): one run, then up to 20 more 100 ms apart while another process holds a
lock or file it needs. The index writes of discarding a copy (`restore`, `rm --cached`) wait the same way. PR #140's
`whileLocked` and BUG-31's backoff are folded into it, so there is one rule and one schedule. A lock still held after
that is said as "Git is busy. Try again in a moment." (Start, a story's start, merge, abandon, filing a bug, discarding
a copy), not as local changes to commit or stash. The list above was checked against current code: `worktree remove`
takes no lock, but now waits through the same path for a file Windows holds; a temporary checkout's `worktree add`
and `worktree prune`, and a merged story's `branch -D`, wait too. Tests: `git-locks.test.ts`,
`feature-start-locked.test.ts`, `story-spawn-locked.test.ts` (server), each with a real lock file.

Review (PR #162): only git's own words count (a quoted lock by its full path, or the system's reason ending git's line), so a file or folder named "busy" no longer reads as git being busy; "Permission denied" is said in git's words. A `worktree add` whose post-checkout hook ran isn't run again. Settling a card after a GitHub merge and recording a bug's checks still settle later when the lock stays. Policy: ADR 0071. Tests: `git-busy-rule.test.ts`, `merge-settle-locked.test.ts`, `feature-approve-locked.test.ts`, `bug-evidence-locked.test.ts`.
