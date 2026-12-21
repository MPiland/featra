---
id: BUG-32
type: bug
title: Settings shows a value that wasn't saved
status: Done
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
  - at: 2026-12-21T05:17:37Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-21T05:17:37Z
    field: status
    from: In Progress
    to: Done
    by: user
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

Review (PR #163): app settings keep one count of changes in the App (`useAppSaves`), so a save answering after a change
on another page doesn't put its value back, and only the latest answer sets or clears the error; project overrides keep
a late failure (`sticky`), and a project switch ignores saves still running for the old one. A save that throws says so
and reloads what is stored. The page shows a short reason, never the system's message (save-failed.ts); main.log keeps
the full error. Tests: `save-races.test.tsx` (failed before, 5 of 5), the host's reason tests and the browser bridge's
refused save.
