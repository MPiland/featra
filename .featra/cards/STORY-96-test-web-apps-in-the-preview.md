---
id: STORY-96
type: story
title: Test web apps in the preview
status: Done
parent: FEAT-11
order: 4
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-96-test-web-apps-in-the-preview
pr: "134"
created: 2026-12-08T12:55:07Z
history:
  - at: 2026-12-08T12:55:07Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-09T01:49:11Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-09T02:34:05Z
    field: status
    from: In Progress
    to: Acceptance
    by: dev-lead
  - at: 2026-12-09T04:51:42Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-09T04:51:42Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

As the person testing a web app, I want to try each scenario in the app's preview next to its steps, and point at what's
wrong when it fails.

## Acceptance criteria

- [ ] For a project with a preview (a dev server Featra can start), the run shows the in-app browser beside the scenarios instead of the plain checklist. Other projects keep the checklist.
- [ ] The run starts the preview if it isn't running, and says so if it can't start.
- [ ] Annotations made in the preview while a scenario is open attach to that scenario's failure or feedback note, and reach the Dev Lead with it.
- [ ] CHANGELOG.md has a plain-language line under Unreleased.

## Tasks

- [x] The preview beside the run
- [x] Annotations attached to failures and feedback
- [x] Tests: attaching annotations to the open scenario (unit), and an e2e journey that fails a scenario with an annotation against a local test page

## Notes

- Builds on STORY-95 and FEAT-10's browser and annotations.
