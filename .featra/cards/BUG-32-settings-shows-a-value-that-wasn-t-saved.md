---
id: BUG-32
type: bug
title: Settings shows a value that wasn't saved
status: In Progress
parent: null
order: 0
origin: bug
role: developer
agent: claude
model: opus
reasoning: null
sessions: []
branch: claude/bug-32-settings-failed-save
pr: https://github.com/MPiland/featra/pull/163
created: 2026-11-18T20:39:26Z
history:
  - at: 2026-11-18T20:39:26Z
    field: status
    from: null
    to: New
    by: dev-lead
  - at: 2026-12-21T02:09:26Z
    field: status
    from: New
    to: In Progress
    by: session:bug-32
---

## Description

When a settings write fails, the Settings page keeps showing the new value and nothing tells the user. One way it
fails is Windows `EPERM` on the rename that saves the file. STORY-63's JsonStore retry now retries that, but the write
can still fail after the retries.

## Acceptance criteria

- [x] A failed save shows an error on Settings and the control goes back to the saved value
- [x] A regression test reproduces the failed save and fails before the fix

## Tasks

## Notes

Filed by the dev lead.

Cause: the page showed each change at once and never looked at the save's answer. App settings: `App.tsx` called
`saveApp` without waiting, and main set its in-memory settings (and the close button) before the file was written, so a
failed write rejected the IPC call and nothing showed it. Project settings: a failed write rejected
`setProjectValue`, and `ProjectPage` kept the value it had shown. The UAT section put the saved value back on a refused
save but never showed why.

Fix: one place on each side. Main stores first and applies only what was stored (`saveAppSettings`), and
`writeProjectValue` answers a failed write with what the files hold and `saveError`. On the page, `useSaves` runs every
App and Project Workflow change: shows it, then what the host stored, and "Couldn't save: …" over the page until the
next change. The UAT section shows its error as the other sections do.

Tests: `packages/client/test/components/settings/save-failed.test.tsx` (General, Appearance, App and Project Workflow,
UAT; failed before the fix, 6 of 6), `apps/desktop/test/settings-save-failed.test.ts` (real stores, a rename that
refuses with EPERM; failed before the fix, 3 of 3), and the e2e `settings.spec.ts` "BUG-32" test (CI). See
decisions.md, 2026-12-21.
