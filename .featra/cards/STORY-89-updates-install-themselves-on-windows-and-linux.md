---
id: STORY-89
type: story
title: Updates install themselves on Windows and Linux
status: New
parent: FEAT-24
order: 1
origin: planned
role: developer
agent: claude
model: opus
reasoning: high
sessions: []
branch: null
pr: null
created: 2026-12-05T14:07:33Z
history:
  - at: 2026-12-05T14:07:33Z
    field: status
    from: null
    to: New
    by: user
---

## Description

As someone using Featra on Windows or Linux, I want a newer release to download and install itself when I say so, so
I stay current without reinstalling by hand.

## Acceptance criteria

- [ ] Every release publishes the update files the installed app reads: the update feed (`latest.yml`,
      `latest-linux.yml` or their equivalent) and any block maps, next to the installers. The release workflow's own
      tests prove they are uploaded.
- [ ] An installed Featra checks for an update at startup and then every few hours. Builds from source, test runs and
      dev runs never check.
- [ ] It offers only releases at the same maturity or higher: an alpha install is offered a newer alpha, beta or
      stable release, and a stable install only a newer stable release. Never an older version.
- [ ] An update it finds downloads in the background, and a "Restart to update" button then appears in the title bar.
      Featra never restarts on its own.
- [ ] Restart to update installs the update and reopens Featra on the new version.
- [ ] A check or download that fails is logged and retried at the next check, without a dialog.
- [ ] An ADR records the updater, its feed and the maturity rule, and ADR 0040's "no auto-update" note points to it.
- [ ] CHANGELOG.md has a plain-language line under Unreleased.

## Tasks

- [ ] Choose the updater library and feed, and record them in the ADR
- [ ] Publish the update files from the release workflow
- [ ] The update service in desktop main, with the maturity rule in shared, tested code
- [ ] The title bar's Restart to update button
- [ ] Tests: the maturity rule and the service against a fake feed (unit), and an e2e journey against a local feed

## Notes

- Fake only the platform: the update feed (a local server), the download and the clock. The maturity rule and the
  service are real code in tests.
- Signing is not part of this story. Windows SmartScreen may warn on an unsigned update; that is expected for now.
