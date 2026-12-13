---
id: STORY-100
type: story
title: Bugs earn their evidence like stories
status: Done
parent: FEAT-12
order: 4
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-100-bugs-earn-their-evidence
pr: "140"
created: 2026-12-11T23:40:00Z
history:
  - at: 2026-12-11T23:40:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-12T03:00:00Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-12T03:30:00Z
    field: status
    from: In Progress
    to: Acceptance
    by: developer
  - at: 2026-12-13T04:53:44Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-13T04:53:44Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

As the person running a project, I want a bug to be checked, proven and accepted the same way as a story, so a fixed
bug reaches Done and its feature can be approved.

## Acceptance criteria

- [x] The project's checks run for a bug in Acceptance on the branch its fix lives on, at the bug's own commit, locally or from CI. A pass marks it Verified and its linked tests mark it Proven, as for a story.
- [x] A bug that is Verified and accepted by the user moves to Done on its own (with acceptance off, once Verified), and its feature's approval is no longer held by it. Proven is shown and asked for, as for a story, without holding Done.
- [x] A new commit on the bug's branch after its checks passed, such as its knowledge commit at Accept, withdraws Verified and the checks run again. A commit that only records the bug's own evidence doesn't.
- [x] A failed check shows on the bug's card with the same next steps a story gets.
- [x] Under Read only, or Propose edits with acceptance off, a bug's handed-in knowledge changes become an Inbox item once the bug is done, as a story's do once merged.
- [x] CHANGELOG.md has a plain-language line under Unreleased.

## Tasks

- [x] Decide where a bug's evidence is recorded without moving the branch past the commit it was checked at (ADR)
- [x] Local checks for a bug on a branch with no checkout of its own
- [x] CI results for a bug read from its feature's PR or the commit's status
- [x] Done for a bug, and its card's states
- [x] Tests: evidence rules for bugs (unit); a server test of a bug checked, accepted and Done; an e2e journey of a bug reaching Done
- [x] Review fixes (PR #140): CI only once a PR includes the commit, acceptance off, report re-read, commit checks link, pagination, branch gone, checkout sweep
- [x] Re-review fixes (PR #140): local checks whenever CI can't speak for the own commit (unpushed, signed out, not reported), CI read from a commit of cards alone on top, checkout sweep safe across processes, no GitHub reads for a settled bug
- [x] Second re-review fixes (PR #140): CI replaces a local verdict in CI mode, a Done bug shows a CI failure as a gap, what waits on CI is read from the card after a restart, a busy ref is retried, CI read from the nearest finished commit, checkout owner file cleanup
- [x] Third re-review fixes (PR #140): a Done bug that CI then fails is reopened (the user's decision), a Done bug is read from CI only while its feature is open, Run checks on a Done bug says why nothing ran, the restart re-read survives an unreadable first read, the later-commits list is bounded, and the busy-ref docs match the code
- [x] Fourth re-review fixes (PR #140): a Done bug waits on CI until CI passes or fails its code, so one done before its fix is pushed is still reopened by a CI failure; while GitHub doesn't have the commit it costs one call an interval, and merging or finishing the feature ends it
- [x] Fifth re-review fixes (PR #140): CI that ran only on a later commit pushed with the fix settles the bug's local result (the card says so) and never reopens it, a feature whose PR merged on GitHub is no longer read or reopened, the commits nearest the own commit are the ones looked at, and the fake `gh` writes its state whole (BUG-65)

## Notes

- From the user's answer during STORY-98: "Treat it like a story. Run tests, verify, have user accept, etc".
- Today checks apply only to stories (review-stages.ts `checksApply`), so a bug is never Verified and never reaches Done.
- feature-checks.ts never writes results to the card on purpose; reuse its temporary checkout, not its silence.
- AC2 reworded in review (Dev Lead): a story's Done doesn't wait for Proven, so a bug's doesn't either (decisions.md, STORY-100 review fixes).
- Re-review (Dev Lead rule, ADR 0068): whenever CI can't speak for a bug's own commit, its checks run on this computer and the card says why.
