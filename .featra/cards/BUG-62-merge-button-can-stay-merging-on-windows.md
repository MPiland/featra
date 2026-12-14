---
id: BUG-62
type: bug
title: Merge button can stay on Merging after the merge on Windows
status: Done
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-62-merge-stays-merging
pr: "144"
created: 2026-12-12T12:00:00Z
history:
  - at: 2026-12-12T12:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-14T15:28:17Z
    field: status
    from: New
    to: In Progress
    by: dev-lead
  - at: 2026-12-14T16:25:45Z
    field: status
    from: In Progress
    to: Acceptance
    by: dev-lead
  - at: 2026-12-14T23:28:03Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-14T23:28:03Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

On Windows, a story's Merge button can keep saying "Merging..." for more than 5 seconds after the merge has finished
and the row shows Merged.

## Acceptance criteria

- [x] The likely contributor is removed (the tests' stand-in for GitHub no longer makes a push wait on its housekeeping), and each step of a merge's settle logs when it is slow, so a repeat names the step. (Reworded by the user's decision; the open cause moved to BUG-70.)
- [x] A regression test reproduces the slow step and fails before the fix. (For the likely contributor, the push's housekeeping, and for the new timing lines; not for the lane wait or the scan, which nothing has shown slow.)

## Tasks

## Notes

- Seen once in CI on PR #140 (run 48958103568, E2E Windows, first attempt): `apps/desktop/e2e/merge-story.spec.ts:100`,
  `expect(merge).toHaveCount(0)` timed out after 5 s. A rerun passed.
- Trace timeline: Merge was clicked at 398.47 s, the row showed Merged at 400.85 s, and the worktree and branches were
  gone by 400.97 s. The server's merge call still hadn't answered 5 s later. The only step left is the final `scanDir`
  in merge-settle.ts, so a stall in the per-project scan queue on Windows is suspected.
- The STORY-100 review confirmed that its diff doesn't touch this path.
- Until this is fixed, treat this failure as a known flake: one rerun only.
- Likely contributor, not a proven cause: the push that deletes the remote branch. Git's receive-pack runs its
  housekeeping after every push, and on Windows the push waits for it. With 8000 loose objects in a local remote, the
  branch was gone in 174 ms and the push ended at 9.5 s. GitHub never does this; the tests' stand-in for GitHub, a bare
  repository on disk, did. The stand-in now leaves its housekeeping out of pushes, as GitHub does (bare-remote.ts).
- But merge-story's remote is small (under receive.unpackLimit, far fewer loose objects than gc needs), so neither gc
  nor a repack is due there; an e2e-sized run took 141 ms with housekeeping and 110 ms without. That doesn't explain
  5 s. The trace doesn't rule out two other candidates: the wait for the card lane before settling, and the scans
  (the final scan took 100 to 495 ms locally, with no stall seen).
- So each settle step now logs to the host log when it takes SLOW_MS or more: ending the session, waiting for the card
  lane, both scans, the card's commit and write, the worktree's removal and the remote branch's deletion. If this
  repeats, main.log names the step.
- The product's behavior is unchanged apart from those log lines.
- The user decided to close this card with AC1 reworded to what was delivered. The open cause, finding and fixing the
  slow step once a repeat names it, is BUG-70.
