---
id: STORY-92
type: story
title: Update notice on macOS
status: Done
parent: FEAT-24
order: 4
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-92-update-notice-on-macos
pr: "126"
created: 2026-12-05T14:07:33Z
history:
  - at: 2026-12-05T14:07:33Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-06T22:24:20Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-06T23:11:23Z
    field: status
    from: In Progress
    to: Acceptance
    by: developer
  - at: 2026-12-07T02:57:03Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-07T02:57:03Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

As someone using Featra on a Mac, I want to know when a newer release is out and where to get it, since an unsigned
Mac app can't install an update itself.

## Acceptance criteria

- [ ] On macOS, when a newer release is found (same checks, schedule, setting and maturity rule as Windows and Linux), the title bar shows "Featra 0.2.1 is out" (the real version) with a Download link to that release's page.
- [ ] Nothing is downloaded or installed on macOS.
- [ ] Help → Check for updates on macOS shows the same notice, or "Featra is up to date".
- [ ] Once the app is signed, switching macOS to self-install is a setting of the update service, not new UI. The ADR says so.
- [ ] CHANGELOG.md has a plain-language line under Unreleased.

## Tasks

- [ ] The notice and its link
- [ ] Tests: the platform rule (unit), and an e2e journey on macOS against a local feed

## Notes

- Builds on STORY-89's update service and STORY-90's menu item.
