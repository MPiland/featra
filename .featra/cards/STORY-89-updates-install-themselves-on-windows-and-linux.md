---
id: STORY-89
type: story
title: Updates install themselves on Windows and Linux
status: Done
parent: FEAT-24
order: 1
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: claude/story-89-updates-install-themselves
pr: https://github.com/MPiland/featra/pull/121
created: 2026-12-05T14:07:33Z
history:
  - at: 2026-12-05T14:07:33Z
    field: status
    from: null
    to: New
    by: user
  - at: 2026-12-05T14:16:32Z
    field: status
    from: New
    to: In Progress
    by: developer
  - at: 2026-12-05T14:58:43Z
    field: status
    from: In Progress
    to: In Review
    by: developer
  - at: 2026-12-05T20:19:06Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-05T20:19:06Z
    field: status
    from: In Review
    to: Done
    by: user
---

## Description

As someone using Featra on Windows or Linux, I want a newer release to download and install itself when I say so, so
I stay current without reinstalling by hand.

## Acceptance criteria

- [x] Every release publishes the update files the installed app reads: the update feed (`latest.yml`, `latest-linux.yml` or their equivalent) and any block maps, next to the installers. The release workflow's own tests prove they are uploaded. (test: tooling/test/release/update-files.test.ts::the update files a release publishes (STORY-89) > are the Windows feed and installer block map, and the Linux feed, tooling/test/release/update-files.test.ts::the update files a release publishes (STORY-89) > are uploaded with the installers: the publish job gives gh every one of them, tooling/test/release/update-files.test.ts::the update files a release publishes (STORY-89) > must all be there, or nothing is published, naming the missing ones, tooling/test/release/update-files.test.ts::the update files a release publishes (STORY-89) > fail the notes job, a dry run too, when the installers came without them, apps/desktop/test/packaging.test.ts::the installers pnpm package builds (STORY-64) > write the update feed and block maps an installed Featra reads beside the installers (STORY-89))
- [x] An installed Featra checks for an update at startup and then every few hours. Builds from source, test runs and dev runs never check. (test: apps/desktop/test/updates.test.ts::an installed Featra checking for updates (STORY-89) > checks at startup and then every few hours, apps/desktop/test/updater.test.ts::which runs check for updates (STORY-89) > an installed Featra: the Windows app, or the Linux AppImage, from the public repo's releases, apps/desktop/test/updater.test.ts::which runs check for updates (STORY-89) > never a build from source, a dev run, an unpacked Linux build, or macOS (it waits for signing), apps/desktop/test/updater.test.ts::which runs check for updates (STORY-89) > never a test run, unless the test points it at a local feed)
- [x] It offers only releases at the same maturity or higher: an alpha install is offered a newer alpha, beta or stable release, and a stable install only a newer stable release. Never an older version. (test: packages/work-format/test/updates.test.ts::the maturity rule: which releases an install is offered (STORY-89) > offers an alpha install a newer alpha, beta, rc or stable release, packages/work-format/test/updates.test.ts::the maturity rule: which releases an install is offered (STORY-89) > offers a stable install only a newer stable release, packages/work-format/test/updates.test.ts::the maturity rule: which releases an install is offered (STORY-89) > ranks rc between beta and stable, packages/work-format/test/updates.test.ts::the maturity rule: which releases an install is offered (STORY-89) > never offers an older or the same version, nor a pre-release name Featra doesn't use, packages/work-format/test/updates.test.ts::the maturity rule: which releases an install is offered (STORY-89) > picks the newest release an install is offered, whatever order the feed lists them in, apps/desktop/test/updates.test.ts::an installed Featra checking for updates (STORY-89) > offers only the same maturity or higher, and never an older version, packages/work-format/test/updates.test.ts::the releases GitHub's releases.atom feed lists (STORY-89) > skips an entry whose link has a malformed escape, keeping the rest (review of PR #121))
- [x] An update it finds downloads in the background, and a "Restart to update" button then appears in the title bar. Featra never restarts on its own. (test: apps/desktop/e2e/updates.spec.ts::updates install themselves (STORY-89) > a newer release downloads, Restart to update appears, and the click installs it, apps/desktop/test/updates.test.ts::an installed Featra checking for updates (STORY-89) > downloads the newest release it is offered, from that release's folder, then says it is ready, apps/desktop/test/updates.test.ts::an installed Featra checking for updates (STORY-89) > never restarts on its own: only install, once an update is ready, does, packages/client/test/components/update-button.test.tsx::Restart to update in the title bar (STORY-89) > appears once main says an update has downloaded, naming the version in its tooltip, packages/client/test/components/update-button.test.tsx::Restart to update in the title bar (STORY-89) > installs only when clicked: Featra never restarts on its own, apps/desktop/test/updater.test.ts::the updater over electron-updater (STORY-89) > downloads only when told, and never installs on quit, apps/desktop/test/updater.test.ts::the updater over electron-updater (STORY-89) > asks GitHub for one block range at a time, as its CDN won't serve several in one request (review of PR #121))
- [x] Restart to update installs the update and reopens Featra on the new version. (test: apps/desktop/e2e/updates.spec.ts::updates install themselves (STORY-89) > a newer release downloads, Restart to update appears, and the click installs it, apps/desktop/test/updater.test.ts::the updater over electron-updater (STORY-89) > installs silently and reopens Featra on the new version)
- [x] A check or download that fails is logged and retried at the next check, without a dialog. (test: apps/desktop/test/updates.test.ts::an installed Featra checking for updates (STORY-89) > logs a failed check and tries again at the next one, with no state for the window, apps/desktop/test/updates.test.ts::an installed Featra checking for updates (STORY-89) > logs a failed download and downloads again at the next check, apps/desktop/test/updates.test.ts::an installed Featra checking for updates (STORY-89) > drops a ready update whose newer download failed, as electron-updater deletes the installer it had (review of PR #121), apps/desktop/test/updater.test.ts::the updater over electron-updater (STORY-89) > logs an error electron-updater emits, instead of dropping it (review of PR #121))
- [x] An ADR records the updater, its feed and the maturity rule, and ADR 0040's "no auto-update" note points to it. (docs/adr/0061-updates-with-electron-updater-from-github-releases.md)
- [x] CHANGELOG.md has a plain-language line under Unreleased.

## Tasks

- [x] Choose the updater library and feed, and record them in the ADR
- [x] Publish the update files from the release workflow
- [x] The update service in desktop main, with the maturity rule in shared, tested code
- [x] The title bar's Restart to update button
- [x] Tests: the maturity rule and the service against a fake feed (unit), and an e2e journey against a local feed

## Notes

- Fake only the platform: the update feed (a local server), the download and the clock. The maturity rule and the
  service are real code in tests.
- Signing is not part of this story. Windows SmartScreen may warn on an unsigned update; that is expected for now.
- AC5's real install and reopen is checked by hand once a release is out: install v0.2.0-alpha.1, then let it update
  to the next release and check Featra reopens on it. The tests fake electron-updater's download and install.
