---
id: STORY-94
type: story
title: Run UAT to accept
status: Done
parent: FEAT-11
order: 2
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-94-run-uat-to-accept
pr: "132"
created: 2026-12-08T12:55:07Z
history:
  - at: 2026-12-08T12:55:07Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-08T17:05:00Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-08T19:30:00Z
    field: status
    from: In Progress
    to: Acceptance
    by: developer
  - at: 2026-12-08T20:41:26Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-08T20:41:26Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

As the person accepting a feature, I want to work through its scenarios and pass them, so that passing is my acceptance
and the feature goes to main without another step.

## Acceptance criteria

- [ ] Opening a feature from the UAT view starts a full-width run with the scenarios on one side and the current scenario's steps, expected result, Pass and Fail on the other, as a checklist.
- [ ] Each Pass or Fail is saved when you click it. Leaving the run, or restarting Featra, keeps the results, and the run reopens where you left off.
- [ ] The run shows progress (for example "4 of 7 passed").
- [ ] When every scenario has passed, the feature is accepted by you, recorded as on any accepted card, and Featra opens its PR to main and merges it once CI is green, as auto-merge does.
- [ ] If CI on that PR fails, the run says so, and the feature isn't marked merged.
- [ ] CHANGELOG.md has a plain-language line under Unreleased.

## Tasks

- [x] The run view and saved results
- [x] Accept-and-merge on a full pass
- [x] Tests: the result store and the all-passed rule (unit), and an e2e journey that passes every scenario and sees the feature accepted and merged against a fake remote

## Notes

- Builds on STORY-93. Fail is recorded here; STORY-95 sends it to the Dev Lead.
