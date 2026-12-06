---
id: BUG-57
type: bug
title: Check for updates can wait forever on a feed that never answers
status: Done
parent: FEAT-24
order: 5
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-57-update-check-timeout
pr: "125"
created: 2026-12-06T21:00:00Z
history:
  - at: 2026-12-06T21:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-06T20:27:56Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-06T21:26:25Z
    field: status
    from: In Progress
    to: Acceptance
    by: developer
  - at: 2026-12-06T22:10:26Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-06T22:10:26Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

In CI run 47694035452 (PR #124, head 344372e), E2E (Windows) failed `update-check.spec.ts:25`: Help > Check for
Updates stayed on "Checking for updates…" for the whole 5 s. The same test passed on Windows in 3 runs before it,
in about 2.9 s. The app's main.log shows the check began and nothing more. A finished check that finds Featra up to
date logs nothing, so the log can't tell a finished check from one still waiting. The likeliest cause is the
releases feed request not answering. In production the feed read was already bounded at 60 s, but the download
wasn't bounded at all, and electron-updater joins its own running check and download, so a stalled download could
keep the check from ending and a check asked for later would join the stuck one.

## Acceptance criteria

- [ ] A check whose feed or download doesn't answer in a set time ends as a failed check, with plain words, and the next check starts fresh.
- [ ] Every check's outcome is logged, including "up to date", so a failed CI run shows where it stopped.
- [ ] A regression test with a feed that never answers fails before the fix.
- [ ] CHANGELOG.md has a plain-language line under Unreleased.

## Tasks

## Notes

- Found while building STORY-91; STORY-91 doesn't touch the check's path.
