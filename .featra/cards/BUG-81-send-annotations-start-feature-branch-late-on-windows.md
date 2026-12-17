---
id: BUG-81
type: bug
title: Send annotations journey misses the started feature branch on Windows
status: New
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: null
pr: null
created: 2026-12-17T04:10:00Z
history:
  - at: 2026-12-17T04:10:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

The end-to-end journey `send-annotations.spec.ts:44` failed once on Windows CI, on BUG-79's accept commit (run
49971151895, job E2E (Windows)). After Start on the approved FEAT-2 draft, the shared helper
`apps/desktop/e2e/browser-journey.ts:18` waits for the branch `feature/2-shaping`. After 5 s the repo still had only
`main`. Every other journey passed, and the same code had passed CI twice on the PR.

## Acceptance criteria

- [ ] The kept logs of that run (`e2e-windows-logs`, `electron-78-logs/main.log` and the window screenshot) are read,
      and the card names the cause: Start was never received, Start was slow, or Start failed.
- [ ] If Featra is at fault, a regression test that fails first proves the fix. If only the test is at fault, it waits
      on what the user sees, not on a longer timeout.
- [ ] No wait is raised.

## Tasks

## Notes

- Not seen before. The new run on this commit counts as its one rerun.
