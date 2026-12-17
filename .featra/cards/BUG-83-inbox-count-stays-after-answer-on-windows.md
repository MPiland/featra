---
id: BUG-83
type: bug
title: Inbox count can stay after the approval is answered on Windows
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
created: 2026-12-17T16:40:00Z
history:
  - at: 2026-12-17T16:40:00Z
    field: status
    from: null
    to: New
    by: dev-lead
---

## Description

The end-to-end journey `inbox.spec.ts:20` failed once on Windows CI (run 50099488883, job E2E (Windows), on BUG-82's
PR at 8591af6e, which changed only server tests). At `apps/desktop/e2e/inbox.spec.ts:48` the test expects the Inbox
entry to read "Inbox" after the approval is answered, but after 5 s it still read "Inbox1, 1 waiting". Every other
journey passed.

## Acceptance criteria

- [ ] The kept logs of that run (`e2e-windows-logs` and the window screenshot) are read, and the card names the cause:
      the answer never reached the server, the server was slow to clear the item, or the count was not sent again.
- [ ] If Featra is at fault, a regression test that fails first proves the fix. If only the test is at fault, it waits
      on what the user sees, not on a longer timeout.
- [ ] No wait is raised.

## Tasks

## Notes

- Not seen before. The new run on BUG-82's next commit counts as its one rerun.
