---
id: BUG-61
type: bug
title: A write onto an unchecked-out feature branch can read stale git
status: Done
parent: FEAT-11
order: 5
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-61-stale-git-after-own-commit
pr: "135"
created: 2026-12-08T20:00:00Z
history:
  - at: 2026-12-08T20:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-09T05:44:49Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-09T05:44:49Z
    field: status
    from: In Progress
    to: Acceptance
    by: dev-lead
  - at: 2026-12-10T18:26:09Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-10T18:26:09Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

A watched project's rescan reuses git's last answer until a file watcher hears a ref move (ADR 0016). Featra's own
commits onto a feature branch nobody has checked out only move a ref, and some systems (macOS especially) report that
late. A writer that reads the card again right after such a commit can see the old copy and be refused as "moved".
STORY-95 fixed this for UAT only, by reading git again on each UAT read (`WorkWatches.scan(dir, { git: true })`). Other
writers onto an unchecked-out feature branch still have the gap: bug filing's after-write scan, `writeFeature` in
feature changes, summary and accept, and spawning a reopened story. ADR 0064's Consequences record it.

## Acceptance criteria

- [ ] After Featra commits a card onto a branch that isn't checked out, the next read of that project sees the commit, even when the file watcher never reports the ref move.
- [ ] Bug filing, feature changes, summary and accept, and spawning a reopened story are each proved by a regression test with a watcher that never fires, failing before the fix.
- [ ] Reading git again happens only after Featra's own commits (not on every `on(dir)`), so listing an MCP chat's tools doesn't run git each time. UAT's per-read flag is removed if the general fix covers it.

## Tasks

## Notes

- Found by STORY-95's CI on macOS and its review (PR #133). The fix there is `work-watch.ts` `scan(dir, { git: true })`.
