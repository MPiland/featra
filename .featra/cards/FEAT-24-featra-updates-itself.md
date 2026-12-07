---
id: FEAT-24
type: feature
title: Featra updates itself
status: done
parent: EPIC-4
order: 4
origin: added
created: 2026-12-05T14:07:33Z
history:
  - at: 2026-12-05T14:07:33Z
    field: status
    from: null
    to: approved
    by: user
  - at: 2026-12-05T14:07:33Z
    field: status
    from: approved
    to: active
    by: dev-lead
  - at: 2026-12-07T14:26:08Z
    field: accepted
    from: null
    to: accepted
    by: user
  - at: 2026-12-07T14:26:08Z
    field: status
    from: active
    to: done
    by: user
---

## Description

Today the only way to get a newer Featra is to download its installer from GitHub Releases and install it by hand.
Featra now checks for updates itself and installs them when you say so.

- Featra checks at startup and every few hours. It offers only releases at the same maturity or higher: an alpha
  install gets newer alphas, betas and stable releases, and a stable install gets only stable releases.
- An update downloads in the background. A "Restart to update" button then appears in the title bar. Featra never
  restarts on its own.
- If agents are working, Restart to update warns and offers to wait until they finish.
- macOS installers aren't signed yet, so a Mac can't install an update itself. There Featra says a new version is out
  and links to its download. Self-install on macOS comes with signing (roadmap, "Signed installers").
- Updates come from the GitHub Releases of the public repo, so no token or account is needed.

Stories, in order: STORY-89 Updates install themselves on Windows and Linux; STORY-90 Check for updates; STORY-91
Updating with agents at work; STORY-92 Update notice on macOS. STORY-90, 91 and 92 build on STORY-89's update service.

## Depends on

- FEAT-19 Installers (the installers and the release workflow that publishes them)
- FEAT-23 Plain-language changelogs (release notes)
