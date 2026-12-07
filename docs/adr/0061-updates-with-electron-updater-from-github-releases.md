# 0061 — Updates with electron-updater, from the public repo's GitHub Releases

Date: 2026-12-05 · Status: proposed

Amends ADR 0040's consequence "Auto-update isn't possible yet". Amended 2026-12-06 (STORY-90): a check the user asks
for shows its result, and automatic checks are a setting. Amended 2026-12-06 (STORY-91): Restart to update asks first
while agents are working, and can wait until they finish. Amended 2026-12-06 (BUG-57): a check that doesn't hear back in
time fails, and every check's outcome is logged. Amended 2026-12-06 (STORY-92): macOS makes the same checks and says a
newer release is out, with a link to its page; how a release is taken is one setting of the update service. Amended
2026-12-07 (BUG-58): the feed read and the download go through sessions that keep the system's proxy settings.

## Context

Until now an installed Featra stayed on its version until the user downloaded a newer installer from GitHub Releases
by hand (ADR 0040). FEAT-24 has it update itself (decisions.md, 2026-12-05): on Windows and Linux it checks at startup
and every few hours, downloads a newer release in the background, and then shows Restart to update in the title bar.
It never restarts on its own. It offers only a release at the install's maturity or higher, and never an older one.
The installers stay unsigned (ADR 0040); macOS only says a new version is out (STORY-92), since an unsigned Mac app
can't replace itself.

Three questions: what downloads and installs an update, where an install learns which releases exist, and which of
them it takes.

## Decision

- **electron-updater** (MIT, from electron-builder, which already builds the installers) downloads and installs. Its
  NSIS updater runs the downloaded installer silently and reopens Featra; its AppImage updater replaces the AppImage
  file. It downloads only the blocks that changed when the old installer's block map is there. Featra sets
  `autoDownload` and `autoInstallOnAppQuit` off, downloads only the release it picked, and installs only on the
  user's click (`quitAndInstall(true, true)`: silent, then reopen). Vite bundles it into main, as it does ws and yaml,
  so it isn't a runtime package the installers carry as a folder.
- **The feed is the public repo's `releases.atom`.** An install reads `https://github.com/MPiland/featra/releases.atom`,
  with no token and no API rate limit, and lists each release's tag. Drafts aren't in it.
- **Featra's own rule picks the release** (`packages/work-format/src/updates.ts`, shared and unit-tested): the newest
  release that is newer than the running version and at its maturity or higher. Maturity is the version's
  pre-release name, in the order alpha < beta < rc < stable (no pre-release part); the user set rc between beta and
  stable (decisions.md, 2026-12-05). A pre-release name Featra doesn't use is never offered. So an alpha install is
  offered a newer alpha, beta, rc or stable release, and a stable install only a newer stable one.
- **electron-updater's generic provider, pointed at the picked release.** Featra sets the feed URL to that release's
  download folder (`/releases/download/<tag>/`), where the updater reads `latest.yml` (Windows) or `latest-linux.yml`
  (Linux) and the installer they name. Its own GitHub provider isn't used. In 6.8.11 it does read `releases.atom`
  and handles the alpha and beta channels, but it treats `rc` as a custom channel, it can't apply "same maturity or
  higher" across channels, and it turns range requests off, so every update would be a full download.
- **One range per request.** The generic provider is set with `useMultipleRangeRequest: false`: GitHub's release
  downloads are served from storage that doesn't answer several ranges in one request.
- **Every release publishes the update files.** Naming the publisher in electron-builder's config (`publish`, with
  `detectUpdateChannel` off so the feed is always `latest`) makes `pnpm package` write the feed files, the NSIS
  installer's block map and `resources/app-update.yml`; it uploads nothing. The package jobs upload them with the
  installers, and the release jobs check they are all there (`tooling/release/update-files.ts`) before publishing
  anything, a dry run too.
- **Only an installed Featra checks**: a packaged app on Windows or macOS, or the AppImage on Linux (`APPIMAGE` is set).
  A build from source, a dev run and a test run never check. An e2e run may point it at a local feed (`FEATRA_E2E=1` with a
  loopback `FEATRA_UPDATE_FEED`); there the download and install are recorded instead of made.
- **An automatic check's failure is logged, never shown.** A failed check or download writes one line to the main log
  and the next check tries again. There is no dialog.
- **A check the user asks for shows how it goes** (STORY-90). Help > Check for Updates checks now, whatever the
  setting below, and says Featra is up to date, shows the download's progress (electron-updater's `download-progress`,
  in whole percents), says the update is ready with Restart to update, or says in plain words whether reading the
  releases or the download failed. The error itself stays in the log. Closing the dialog leaves the check running.
  Where Featra doesn't check (a build from source, a dev run, or an unpacked build on any OS), it says so, and the setting below is turned off with the same
  words. Where it does but its updater didn't start, the check says it failed.
- **One check at a time.** A check asked for while one runs (the startup or scheduled check, or a slow download)
  follows the running one and never starts a second.
- **A check that doesn't hear back fails** (BUG-57). The releases feed read gets 60 s from the request to the last
  byte (30 s until BUG-58: the read now keeps the system's proxy settings, and Chromium waits about 30 s on a proxy
  script that never answers before it connects directly, so such a script delays a check by about 30 s, and a 30 s
  limit failed every check behind it); the download gets 60 s without progress, counted from its start and from each progress event, so a slow
  download that keeps moving takes as long as it needs. Both values are in `apps/desktop/src/update-deadline.ts`
  (`UPDATE_TIMEOUTS`) and are injectable, with the clock, for tests. Giving up aborts the request: the feed read's
  fetch, or electron-updater's download through its `CancellationToken`, after which the next download uses a
  new electron-updater updater, since electron-updater joins its own running check and download. The check ends as a
  failed check with the usual plain words, and the next check starts fresh.
- **Update requests keep the system's proxy settings** (BUG-58). Electron's default session connects directly (BUG-40,
  ADR 0046), so a feed read through it (`net.fetch`) failed every time behind a proxy that blocks direct connections.
  The feed is now read through its own session, partition `featra-updates` (`UPDATES_PARTITION` in
  `apps/desktop/src/update-host.ts`): in memory and uncached, so each check reads the feed afresh, and with the proxy
  settings Chromium gives any session nothing has set, which are the command line's proxy switches if given, else the
  system's (automatic detection, a proxy script, or fixed servers). Featra calls no `setProxy` on it: `mode: "system"`
  would take the system's settings but drop the command-line switches, which an administrator or the e2e journey may
  use. electron-updater's own requests (`latest.yml`, the block maps and the installer) already go through its own
  session, partition `electron-updater` (6.8.11, `electronHttpExecutor.ts`: every request is `net.request` on
  `session.fromPartition("electron-updater", { cache: false })`), which Featra never sets direct either, so the download
  keeps the same settings. electron-updater has no option to take another session, so the two are separate and each
  looks the proxy settings up once. The updates session is made at the first feed read, and with automatic checks on
  that read runs as Featra starts, so an installed Featra may look up a proxy script or WPAD at launch. That is safe
  because the updates session is a network context of its own: the window's session and the default one stay direct,
  as ADR 0046 decided, so the window and the local server never wait on that look-up (`update-startup-proxy.spec.ts`
  launches with a local feed, automatic checks on and a proxy script that never answers). A run with no update source
  (a dev run, a test run without a local feed) never makes the session.
- **Every check's outcome is logged**: up to date, downloading, ready, still ready (a ready update found again), or failed with
  the reason, so a log shows where a check stopped.
- **macOS says a newer release is out** (STORY-92). An unsigned Mac app can't replace itself, so there a check reads the
  same feed with the same maturity rule, timeouts, schedule, setting and logging, and then, instead of downloading,
  the title bar says "Featra 0.2.1 is out" with Download, and Help > Check for Updates says the same or that Featra is
  up to date. Download opens the release's page (`https://github.com/MPiland/featra/releases/tag/<tag>`) in the OS
  browser through the window's usual external link; the window takes a page from main only if it is one of the public
  repo's release pages (`isReleasePage`), so the notice opens nothing else. Nothing downloads or installs, and
  electron-updater isn't loaded.
- **How a newer release is taken is a setting of the update service** (STORY-92): its `mode`, "install" or "notify",
  picked in one place, `updateMode` in `apps/desktop/src/updater.ts`, from the platform: macOS "notify", Windows and
  Linux "install". The window shows whichever the service reports and has no platform rule of its own. Once the Mac app
  is signed, switching macOS to install itself is that rule saying "install", with macOS's update files published and
  electron-updater's Mac updater in `update-host.ts`; no new UI. An e2e run may set the mode (`FEATRA_UPDATE_MODE`,
  honoured only with `FEATRA_E2E=1`), so each journey runs on every OS.
- **Automatic checks are a setting**: "Check for updates automatically" in Settings > General, on by default. Off, the
  startup and scheduled checks don't run and only Help > Check for Updates checks. The schedule keeps running and
  reads the setting at each tick, so turning it back on takes effect at the next tick without a restart.
- **Restart to update asks first while agents are working** (STORY-91). Whether a chat counts is the chat list's own
  rule (work-format's `isWorking`): its turn is running, or it is a story session Queued for a slot, which starts on
  its own. A chat waiting on an approval or a question mid-turn counts; one waiting on the user's reply doesn't. The
  chat list marks each working row that isn't Queued "Working", with the dot beside it when it waits on the user
  mid-turn; a Queued row says Queued. The marker sits beside the row's button and describes it, so the row's name
  stays the chat's title. A running row never waits on a reply, so the Working and Queued rows are the
  count. The server also counts a Dev Lead holding story notices it will be sent once its turn is free: a restart
  would lose them. Not while they wait for the user, after the user stopped its turn, so a restart is never stuck on
  the user; those notices live only in the server's memory, so a restart then drops them (persisting them is on the
  roadmap). It counts the chats of every open project and pushes the count as it changes (`chat.working`), so a chat
  in a project that isn't in front counts too. The push waits for the microtask after a change, so a step the
  server takes in passing, such as a story turn ending while the session queued behind it starts, never shows 0
  between two working counts. The restart itself is the window's: the title bar's button and Check for Updates'
  button both go through one hook. With none working it installs at once; with some it offers Restart anyway, Restart
  when they finish, and Cancel (the dismiss, focused first). Restart when they finish waits in the window, saying so in
  the title bar with a Cancel, and installs once the server counts none working; focus moves to that Cancel as the
  wait starts, and back to Restart to update when the wait ends, only if focus was on that Cancel (never taken from
  elsewhere). Agents that finish while the prompt is open turn it into "No agents are working now. Restart now?"
  with Restart now. A count the server can't give (it is
  unreachable) asks nothing, so the restart is never stuck behind it. The wait ends with the update: once it is no
  longer ready (its download was cleared) the wait is dropped, so it never installs later unasked. Main still installs
  whatever it is told to; it doesn't know about agents.

### Options not taken

- **electron-updater's GitHub provider.** It treats rc as a custom channel, can't express the maturity rule across
  channels, and downloads every update in full.
- **Counting working agents in the window** from each project's chat list (STORY-91): the window watches only the
  project in front, so chats in other open projects would be missed.
- **Waiting in main** for agents to finish: main would need the server's chat state, and a wait the user can see and
  cancel belongs with the title bar that shows it.
- **Reading the feed through the default session with its proxy back on** (BUG-58): the default session serves more
  than the update check, so its proxy look-up at startup could again hold up requests the window waits on, which ADR
  0046 removed.
- **`setProxy({ mode: "system" })` on the updates session** (BUG-58): it ignores the command line's proxy switches, so
  `--proxy-server` would no longer reach the update check, and the e2e journey could not fake a proxy without changing
  the runner's own settings.
- **Reading the feed through electron-updater's session** (`netSession`): one proxy look-up for both, but on macOS
  electron-updater isn't loaded (STORY-92), and the partition name is electron-updater's to change.
- **The GitHub REST API** for the release list: rate-limited to 60 calls an hour per address without a token.
- **Update.Electron.org / Squirrel.Windows** (Electron's built-in `autoUpdater`): needs Squirrel installers, not NSIS,
  and on macOS a signed app.
- **Bundling it as a runtime package** copied into the installers: it would need its own licence notices and staging
  for code main can bundle.

## Consequences

- Windows and Linux testers get each release without a manual download, once they run v0.2.0-alpha.1 or later.
- Unsigned installers mean Windows SmartScreen may warn when an update installs, as it does on the first install.
- A release missing a feed file or block map fails before publishing, so no install is left reading a release it
  can't download.
- macOS publishes no update files yet; it tells Mac users a release is out and links its page (STORY-92), and signing
  can switch macOS to the same updater later by changing `updateMode`.
- `releases.atom` lists only about the 10 newest releases. An install more than ten releases behind at its own
  maturity could miss the one it should take; ROADMAP.md has paging through the feed or the API as a later item.
- A download that fails removes the installer an earlier one left ready (electron-updater clears it), so Restart to
  update goes away until the next check downloads again. After a restart without installing, the startup check finds
  the installer electron-updater cached, matches its sha512, and reuses it rather than downloading it again.
- Behind a proxy, checks and downloads go through it (BUG-58). `update-proxy.test.ts` proves the feed read uses the
  updates session, untouched, and not the direct default one; `update-proxy.spec.ts` proves it end to end with a
  proxy given by `--proxy-server` (loopback not bypassed), while the window's requests stay direct. The first check
  waits on the proxy look-up (WPAD or a proxy script) as any request through the system's settings does, about 30 s
  for a proxy script that never answers; the window never does (`update-startup-proxy.spec.ts`). A proxy that asks for a password is answered only as Chromium does on its own (the OS's single sign-on
  on Windows); Featra shows no prompt.
- electron-updater is loaded only when Featra really checks (a dynamic `import()`), so other runs never load it.
- The feed's address is tied to the public repo (`UPDATE_REPO`); moving the repo means a release that still answers
  at the old address.
