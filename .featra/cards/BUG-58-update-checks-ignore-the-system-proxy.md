---
id: BUG-58
type: bug
title: Update checks ignore the system proxy
status: Done
parent: FEAT-24
order: 6
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/bug-58-updates-use-system-proxy
pr: "127"
created: 2026-12-06T23:00:00Z
history:
  - at: 2026-12-06T23:00:00Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-07T03:24:18Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-07T04:39:54Z
    field: status
    from: In Progress
    to: Acceptance
    by: developer
  - at: 2026-12-07T08:05:49Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-07T08:05:49Z
    field: status
    from: Acceptance
    to: Done
    by: user
---

## Description

Featra reads the releases feed with `net.fetch` on Electron's default session. BUG-40 set that session to connect
directly, so the update check skips the system's proxy settings. Behind a proxy that blocks direct connections, every
check fails and Featra never learns about a new release. The download may have the same problem. The BUG-57 developer
found this while building BUG-57.

## Acceptance criteria

- [x] The feed read and the download use the system's proxy settings, while the BUG-40 behavior for local connections stays as it is.
- [x] A regression test fails before the fix. It shows the update requests going through a session that honors the system proxy and not through the direct one.
- [x] ADR 0061 says which session the updater uses and why.
- [x] CHANGELOG.md has a plain-language line under Unreleased.

## Tasks

## Notes

- Found while building BUG-57 (PR #125).
