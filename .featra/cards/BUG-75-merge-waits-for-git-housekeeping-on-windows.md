---
id: BUG-75
type: bug
title: Merge waits for git's housekeeping on Windows
status: Done
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-75-fetch-maintenance
pr: null
created: 2026-12-15T10:00:00Z
history:
  - at: 2026-12-15T10:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-15T10:05:00Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-15T10:30:00Z
    field: status
    from: In Progress
    to: In Review
    by: dev-lead
  - at: 2026-12-15T19:41:34Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-15T19:41:34Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

On Windows, a story's Merge can wait for git's housekeeping. After a fetch, a commit or a merge, git starts
`git maintenance run --auto --detach`. Windows can't detach it, so the command waits for it to finish, and in a
repository whose gc is due, Merge (and other actions that commit) waits for a whole gc.

## Acceptance criteria

- [x] The git Featra runs where the user waits (a merge's fetches, its fast-forward, and Featra's commits) starts none of git's housekeeping, on any git version.
- [x] A regression test proves it from git's own trace, without depending on timing, and fails before the fix.

## Tasks

## Notes

- Found while looking into BUG-70. Measured on Windows with git 2.55: with gc due, a `git fetch` took 843 ms, against
  about 170 ms otherwise, and the repository had no loose objects left when it returned, so the gc ran inside it.
- GIT_TRACE shows `git fetch`, `git commit` and `git merge --ff-only` each start `git maintenance run --auto --quiet
  --detach`; `git push` doesn't on the pushing side.
- The fix is in `moveRefs` (own-commits.ts), which every such git run goes through (own-commits-sites.test.ts checks
  that). It passes `-c maintenance.auto=false -c gc.auto=0` to fetch, pull, commit, merge, rebase, cherry-pick and am
  (git-housekeeping.ts). The user's own git still does the housekeeping.
- Regression test: server `git-housekeeping.test.ts`. Before the fix it failed with `git maintenance run --auto
  --quiet --detach` in the trace of `fetchTip`, of a commit and of a fast-forward.
