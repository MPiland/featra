---
id: BUG-72
type: bug
title: An unexpected commit lands on the feature branch in Windows e2e
status: Done
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-72-73-feature-start
pr: https://github.com/MPiland/featra/pull/151
created: 2026-12-14T22:30:00Z
history:
  - at: 2026-12-14T22:30:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-15T16:07:02Z
    field: status
    from: New
    to: In Progress
    by: session:bug-72-73
  - at: 2026-12-15T16:38:20Z
    field: status
    from: In Progress
    to: In Review
    by: session:bug-72-73
  - at: 2026-12-15T19:10:49Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-15T19:10:49Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

On Windows, two end-to-end tests have failed because a commit landed on the feature branch when nothing should have
committed there. Who made the commit, and why, is not known.

## Acceptance criteria

- [x] When a git step in the end-to-end helpers fails, the test output names the commits that moved the branch: the HEAD and branch reflogs, `git log --all` with authors, times and messages, and every ref. This is the soak dump from BUG-67, kept for good in `apps/desktop/e2e/draft-project.ts` `git()`.
- [x] The commit is named and its cause is found. In run 49380854298 (knowledge-inbox) this is shown from the run's own trace and frames. In run 49385336145 (uat-preview) it is inferred from the code and the timing, because that run kept no git dump. The dump above now names it if it happens again.
- [x] A regression test that reproduces it fails before the fix, and the fix doesn't raise a wait.

## Tasks

## Notes

- Run 49380854298 (PR #148, E2E Windows), `knowledge-inbox.spec.ts:83`: the poll of `feature/2-shaping~1` expected
  the tip 01b6e771 and got 9dcd85da. The page showed "2 changes written" and two commits GitHub didn't have yet. So an
  extra commit had landed after "Merged" and before Approve. The trace has a single `knowledge.approve`.
- Run 49385336145 (PR #143 at 1229e5d7, E2E Windows), `uat-preview.spec.ts:120`, failed in its own setup:
  `git commit -q -am "FEAT-2: led by the Dev Lead's chat"` (`draft-project.ts:20` via `uat-journey.ts:46`) got
  "'HEAD': is at 37168187… but expected f4bf73b3…". Something committed to the branch during the test's commit.
- Both came right after main c4f7b7dc (#145, BUG-63) was merged into the PR. #145 is suspected but not proven.
- 79 Windows soak runs didn't reproduce it, with the dump in place: knowledge-inbox 15/15 on PR #148's head
  (run 49389353569), 16/16 on main c4f7b7dc (run 49394889684), and knowledge-inbox plus uat-preview 48/48 on main
  c4f7b7dc (run 49400032046).
- Found (decisions.md, BUG-72 and BUG-73): both commits were the app's own. In run 49380854298 it was merge-settle's `STORY-1: merged into feature/2-shaping`, read before it landed, because the row's "Merged" comes from GitHub's PR state. In run 49385336145 it was feature-refresh's `FEAT-2: PR opened` record racing `leadFeature`'s side-worktree commit. The second is inferred from the code and the timing; that run kept no git dump.
