---
id: STORY-90
type: story
title: Check for updates
status: Done
parent: FEAT-24
order: 2
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-90-check-for-updates
pr: https://github.com/MPiland/featra/pull/123
created: 2026-12-05T14:07:33Z
history:
  - at: 2026-12-05T14:07:33Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-06T15:30:06Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-06T16:49:06Z
    field: status
    from: In Progress
    to: In Review
    by: developer
  - at: 2026-12-06T17:44:11Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-06T17:44:11Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

As someone using Featra, I want to check for an update when I choose, and to turn automatic checks off, so I control
when Featra looks.

## Acceptance criteria

- [x] Help → Check for updates checks now and shows the result: "Featra is up to date", the download's progress, or what went wrong in plain words. (test: apps/desktop/e2e/update-check.spec.ts::Check for updates (STORY-90) > with automatic checks off, Help > Check for Updates checks now and shows the result, packages/client/test/components/update-check.test.tsx::Help > Check for Updates (STORY-90) > checks now, and says Featra is up to date, packages/client/test/components/update-check.test.tsx::Help > Check for Updates (STORY-90) > shows the download's progress, then offers Restart to update once it is ready, packages/client/test/components/update-check.test.tsx::Help > Check for Updates (STORY-90) > says what went wrong in plain words, packages/client/test/components/update-check.test.tsx::Help > Check for Updates (STORY-90) > says so where Featra doesn't update itself (a build from source), packages/client/test/components/update-check.test.tsx::Help > Check for Updates (STORY-90) > reads a malformed check from main as a failed check, never as up to date, apps/desktop/test/update-host.test.ts::main's answer to Help > Check for Updates (STORY-90) > says Featra doesn't update itself where there is no update source (macOS until STORY-92), apps/desktop/test/update-host.test.ts::main's answer to Help > Check for Updates (STORY-90) > says the check failed, not that Featra doesn't update itself, when its updater didn't start, apps/desktop/test/updates.test.ts::Help > Check for Updates and the automatic checks setting (STORY-90) > says Featra is up to date when no newer release is offered, apps/desktop/test/updates.test.ts::Help > Check for Updates and the automatic checks setting (STORY-90) > follows a newer release's download in whole percents, then says it is ready, apps/desktop/test/updates.test.ts::Help > Check for Updates and the automatic checks setting (STORY-90) > says where a check went wrong: reading the releases, or downloading one, apps/desktop/test/updates.test.ts::Help > Check for Updates and the automatic checks setting (STORY-90) > says a ready update is ready when a check finds it again, without downloading it again, apps/desktop/test/updater.test.ts::the updater over electron-updater (STORY-89) > passes electron-updater's download progress to the download under way, and to nothing after it (STORY-90), packages/client/test/menu.test.tsx::AC5: app menu > opens File, Edit, View, Go and Help, modelled on Claude's menu in Title Case, with each item's shortcut)
- [x] App settings have a "Check for updates automatically" switch, on by default. Turned off, Featra checks only when asked. (test: apps/desktop/e2e/update-check.spec.ts::Check for updates (STORY-90) > with automatic checks off, Help > Check for Updates checks now and shows the result, apps/desktop/test/updates.test.ts::Help > Check for Updates and the automatic checks setting (STORY-90) > with automatic checks off, checks neither at startup nor on the schedule, only when asked, packages/client/test/components/update-check.test.tsx::Settings > General > Check for updates automatically (STORY-90) > is on by default, and turning it off is saved for main to read, packages/client/test/components/update-check.test.tsx::Settings > General > Check for updates automatically (STORY-90) > can't be changed, and says why, where Featra doesn't update itself, packages/client/test/bridge.test.ts::stored UI state > checks for updates automatically unless the stored setting turns it off (STORY-90))
- [x] A check asked for while one is running doesn't start a second one. (test: apps/desktop/test/updates.test.ts::Help > Check for Updates and the automatic checks setting (STORY-90) > doesn't start a second check when one is asked for while one runs: it follows the running one, packages/client/test/components/update-check.test.tsx::Help > Check for Updates (STORY-90) > follows a check already running, showing where it is)
- [x] The roadmap's "Help menu links" item no longer lists Check for Updates. (ROADMAP.md)
- [x] CHANGELOG.md has a plain-language line under Unreleased.

## Tasks

- [x] The Help menu item and its result
- [x] The app setting, read by the update service
- [x] Tests: the setting and the single-check rule (unit), and an e2e journey for the menu item against a local feed

## Notes

- Builds on STORY-89's update service.
- The menu item is in every desktop window. A build from source (and macOS until STORY-92) has no update service, so
  the dialog says "This copy of Featra doesn't update itself." and the setting is turned off with those words;
  STORY-92 replaces that on macOS with its notice.
- ADR 0061 is amended: a check the user asks for shows its result; automatic checks are a setting.
