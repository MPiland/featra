# Decisions log

Short, dated decisions made in conversation. Larger, durable decisions get an ADR in `docs/adr/`.

- 2026-11-04 — Product name: Featra. Trademark and registrar check before public release.
- 2026-11-04 — M1 split into M1a (core loop, manual merges) and M1b (auto-merge, approval screen, annotations, UAT,
  knowledge promotion). Remote control is M2.
- 2026-11-04 — Claude is the only provider in M1; Codex and ACP agents in M2.
- 2026-11-04 — Home view is the feature list; the stage board is a read-only secondary view.
- 2026-11-04 — Burn-up counts items (stories and bugs) in both progress modes: task ticks are not history events, so a
  task-level burn-up can't be rebuilt from `history[]`. Feature rows still honour the `tasks` setting.
- 2026-11-04 — In `tasks` progress mode a Done story counts all its tasks as done.
- 2026-11-04 — Acceptance is explicit: `accepted`/`withdrawn` events. Moving a card back does not silently revoke it.
- 2026-11-04 — Claude provider: Agent SDK with `pathToClaudeCodeExecutable` set to the user's installed `claude`
  (the T3 Code pattern). Featra never offers a login or reads credentials. Anthropic's SDK terms make this a grey
  area; an API-key provider is on the roadmap as a fallback. See `docs/spike-claude-sdk.md`.
- 2026-11-04 — Sessions keep the SDK's default `settingSources` (user, project, local) so they behave like the user's
  own `claude`.
- 2026-11-04 — TypeScript is restricted to erasable syntax (`erasableSyntaxOnly`) so packages run under Node's
  built-in type stripping without a build step.
- 2026-11-05 — Researcher stories (no code, so no CI) reach Done on the user's Accept alone, whatever `requireAccept` says.
  All other stories still need Verified.
- 2026-11-05 — STORY-18 app shell:
  - The window is frameless and the client draws the title bar, with its own minimise/maximise/close on Windows and
    Linux. macOS keeps its native traffic lights (`titleBarStyle: hiddenInset`).
  - The Menu button opens File / Edit / View / Go / Help, modelled on the Claude desktop app's menu, in Title Case
    (sent back twice by the user; replaces the first flat developer menu and then a generic one). The model is
    `packages/client/src/menu.ts`. Items not built yet are hidden, not greyed; later stories add theirs (New Chat, New
    Project…, Open Folder…, pane toggles, Keyboard Shortcuts, Find, Previous/Next Chat). Only Back and Forward grey
    out, when there is nowhere to go (user decision). STORY-20 added Help > Keyboard Shortcuts (Ctrl+/), opening the
    shortcuts page in Settings.
  - File: Settings… Ctrl+,, Close Window Ctrl+Shift+W (hides to the tray, like the close button), Exit. Exit has no
    shortcut on Windows and Linux, as in Claude; Ctrl+Q is not bound, and Alt+F4 stays close-to-tray. macOS shows
    "Quit Featra" ⌘Q (user decision).
  - Edit: Undo, Redo, Cut, Copy, Paste, Delete, Select All. Delete has no shortcut label: the Delete key is Chromium's.
  - View: Sidebar (a checkmark while shown) Ctrl+B, Actual Size Ctrl+0, Zoom In Ctrl+=, Zoom Out Ctrl+-, Full Screen
    F11, Reload F5. Go: Back Alt+Left, Forward Alt+Right, then Work, Inbox, Artifacts and Plugins (the sidebar's views;
    Settings is in File). Help: Troubleshooting › (Show Logs in File Explorer, Toggle Developer Tools, Clear Cache and
    Restart, Reset App Data…), About Featra.
  - Every shortcut the menu shows works from the keyboard too; the client handles them in one keydown listener. macOS
    uses its own keys: ⌘W, ⌃⌘F, ⌘R, ⌘[ and ⌘]. Show Logs names the platform's file manager (File Explorer, Finder,
    File Manager). Redo is Ctrl+Y on Windows, Ctrl+Shift+Z on Linux and ⇧⌘Z on macOS.
  - No Theme submenu: theme moves to Settings > Appearance in STORY-20 (user decision). STORY-20 built it; the
    `setTheme` bridge is what it uses. The default is System.
  - Featra writes a minimal main-process log, `userData/logs/main.log` (start, hide/show, troubleshooting, quit), so
    Show Logs opens something real. Past 1 MB it is moved to `main.old.log` on the next start. Writes never throw.
  - Clear Cache and Restart clears Chromium's HTTP cache and keeps stored settings. Reset App Data… asks first (Cancel
    is focused), then clears web storage, the cache, `ui-state.json` and `app-state.json`, and restarts; projects and
    the log are kept. Both log the step and relaunch (`app.relaunch()` + quit). The logic is
    `apps/desktop/src/troubleshoot.ts`, free of Electron imports.
  - The window's session is in memory, so any restart clears it (BUG-40, ADR 0046). Both actions clear Electron's
    default session, which holds what older versions left on disk.
  - Edit items send the command to main, which calls `webContents.undo/redo/cut/copy/paste/selectAll`, the same calls
    Electron's menu roles make. The menu puts focus back on the field the user was in before running an item. The
    keyboard shortcuts for editing are left to Chromium.
  - No native menu on Windows and Linux (`Menu.setApplicationMenu(null)`): Electron's default menu has its own
    zoom and reload accelerators that would bypass the saved state. macOS gets only the `appMenu` and `editMenu` roles,
    for the menu bar, ⌘Q and the system edit shortcuts.
  - Zoom steps are Chromium's (50%–200%). Zoom and theme are saved in `ui-state.json` with the sidebar state; unknown
    values fall back to 100% and System. A stored zoom between steps snaps to the nearest one.
  - A stored Light/Dark theme sets `data-theme` on `<html>` (pinning the CSS tokens) and `nativeTheme.themeSource`
    (native surfaces); System removes both overrides. Main applies the stored theme before the window opens.
  - In a plain browser tab the menu leaves out Close Window, Exit, Full Screen and Troubleshooting, which can't work
    there, and F11 and Ctrl+Shift+W are left to the browser.
  - About is a modal dialog: the app behind is inert, Tab stays inside, Escape closes, and focus
    returns to where it was. About reads the version from the desktop package (`app.getVersion()`).
  - The title bar shows the view title only ("Work"). STORY-19 added the "· manager" project suffix after it.
  - Window chrome state (sidebar collapsed, zoom, theme) is `ui-state.json` in Electron's `userData`, written by main
    (atomic, flushed before quit), not renderer `localStorage`. `FEATRA_USER_DATA_DIR` overrides the folder. STORY-20
    moved the theme out to `settings.json`; `ui-state.json` keeps the sidebar and zoom.
  - Close goes to the system tray (sent back by the user): the close button and Alt+F4 hide the window and the app keeps
    running, so agent sessions carry on. STORY-20 made it the Settings > General > Close button
    setting (default Minimize to tray); set to Quit, closing quits. The logic is `apps/desktop/src/lifecycle.ts`, free of Electron imports.
  - Exit exits: File > Exit, the tray's Exit and any other quit (⌘Q, OS shutdown, `before-quit`) let the window close
    for real. A second launch reveals the running window (`requestSingleInstanceLock`, per userData).
  - The tray icon is a placeholder until there is a logo: a blue rounded square with a white "F"
    (`apps/desktop/assets/tray.png`, `tray@2x.png`). Left-click shows the window; right-click offers Show Featra and
    Exit.
  - The "still running in the system tray" notice is an OS notification on the first close only; that it was shown is
    remembered in `app-state.json` in userData (main's own state, apart from `ui-state.json`).
  - macOS: close hides the window and the app stays in the Dock; the Dock icon reopens it. No tray icon and no notice,
    since staying in the Dock is the platform convention.
  - Linux is a supported M1 platform: the window, title bar controls, menu and shortcuts are the Windows set (Redo
    aside). Linux trays are StatusNotifierItems, so close goes to the tray only when a StatusNotifier host owns
    `org.kde.StatusNotifierWatcher` on the session bus (KDE, most desktops, GNOME with the AppIndicator extension).
    Main asks with `dbus-send ... NameHasOwner`, then `gdbus` if dbus-send is missing; if neither can run, there is no
    tray. Without one (stock GNOME) close quits: an icon there would be invisible and the window unreachable. The check
    is `hasTrayHost` in `apps/desktop/src/tray-support.ts`, with the command runner injected, and is logged at start.
  - Linux trays often ignore clicks, so the tray always has its right-click menu; there, Show Featra is the restore
    path the tests use.
  - Quit finishes with `app.exit(0)` once the stores and log are flushed in `will-quit`, not a second `app.quit()`. On
    Linux (WSLg) a re-entered quit after the developer tools had been opened was sometimes dropped and the app hung
    (bug found on Linux; regression test in `tray.spec.ts`). By `will-quit` every window is closed and every quit
    handler has run, so nothing is skipped.
  - BUG-1 (found by the user after STORY-18 was accepted): the title bar's maximize button didn't know the window's
    state, so in full screen it un-maximized and the OS snapped the window back. Main now sends `{ maximized,
    fullScreen }` on `maximize`, `unmaximize`, `enter-full-screen` and `leave-full-screen`, whoever caused them (the
    button, F11, the menu, a title-bar double-click, Win+Up, snapping), and the client asks for it on load. The
    button reads Maximize, Restore Down (Restore on Linux, the GNOME/KDE word) or Exit Full Screen, with a restore
    icon for the last two and the same text as its tooltip; in full screen it leaves full screen, which puts back the
    size and maximized state the window had. View > Full Screen is a checkmark item. The rules are `sizeButtonAction`
    and `sizeButtonFor` in `packages/client/src/bridge.ts`.
  - Maximising is up to the window manager too: WSLg's can, xvfb (none) can't. There the e2e test proves the button
    keeps saying Maximize after a maximize request goes nowhere, instead of maximizing.
  - Minimise is up to the window manager. WSLg's does not advertise `_NET_WM_STATE_HIDDEN` and xvfb has none, so there
    Electron never reports the window minimised, even a framed one (checked with plain Electron). Corrected by BUG-4:
    under WSLg `minimize()` does minimise the window on the Windows side; only Electron and X don't know it. The tray test asserts that the
    title bar asked to minimise and then the outcome the WM supports (minimised, or still shown); the restore and focus
    after Show Featra are asserted everywhere.
  - E2E runs set `FEATRA_E2E=1`: main then records notifications and Show Logs' "show in folder" instead of doing
    them, `FEATRA_E2E_TRAY=absent` fakes a desktop with no tray host, a restart quits without relaunching (the test launches the next instance itself), and main exposes its
    real Tray to the test, which emits the tray's click and chooses its menu items (Playwright can't click the
    notification area). Alt+F4 is proved through `BrowserWindow.close()`, the call the OS close takes.
  - Back/forward is an in-memory view history; it does not survive a restart.
  - The light palette mirrors the dark mockup. Two colours differ from the mockup to meet AA: the menu shortcut hint uses
    `--tx2` (the mockup's `--tx3` is 3.4:1 on a focused item in dark), and light `--ok` is `#186f3f`.
  - No bundled webfont: Inter if the user has it, else Segoe UI / the system font. Nothing is fetched from Google Fonts.
  - The client talks to the host only through the `FeatraBridge` contract (`packages/client/src/bridge.ts`); a plain
    browser gets a localStorage fallback, which keeps the client usable for remote control later.
  - Main and preload are bundled by Vite to CommonJS, preload on its own because a sandboxed preload can't require chunks.
  - `pnpm test` runs Vitest and then the Electron e2e suite (which builds first); `pnpm test:unit` runs Vitest only.
  - Releases younger than pnpm's `minimumReleaseAge` are held back with `overrides` (vite 8.3.5, jsdom 30) or a
    lower range (electron ~45.2.2), not added to `minimumReleaseAgeExclude`.
- 2026-11-05 — Linux is a supported M1 platform alongside Windows and macOS. Each story's tests also run on Linux
  (Ubuntu under WSL2 on the dev machine). Linux trays often ignore a click, so the tray always has a right-click menu
  with Show Featra and Exit; when no tray is available, the close button quits instead of hiding the window.
- 2026-11-05 — A one-off WSLg e2e failure is not a product bug. Reset App Data e2e failed once on WSLg while the Windows
  suite ran on the same machine.
  - Not reproduced in about 3,120 isolated menu.spec runs on WSLg, with and without diagnostics, plus the test alone ×20
    and the full suite ×4. Two more isolated failures came without stderr, and possibly during other sessions' runs.
  - It reproduced at once with the Windows suite running alongside (1 of 40). Stderr showed `X connection error
    received` (Chromium `ui/gfx/x/connection.cc`): WSLg's X server dropped the app's connection, and Chromium shuts the
    app down on that. No app code is involved, so assertions are unchanged and there is no product fix.
  - Rule: run the WSLg e2e suite on its own, not alongside another Electron suite on the same machine. Investigate
    immediately if it recurs in a run on its own.
- 2026-11-05 — STORY-20 Settings:
  - Settings is a view in the main area, like Claude desktop's, not a separate window. It is reached from the sidebar,
    File > Settings… (Ctrl+,, ⌘,) and Help > Keyboard Shortcuts (Ctrl+/, ⌘/). A view shares the shell's menu,
    shortcuts and theme for free, and a second BrowserWindow would need its own preload, focus and close-to-tray
    rules. The story title's "window" is met by this page.
  - Pages, in two scopes. App: General (Close button), Appearance (Theme), Workflow, Keyboard shortcuts.
    Project: Workflow. The work settings page has the same name at both scopes (user feedback: "Work" read as the Work
    view; "Progress and review" repeated as its first section heading, so it became "Workflow"). In a plain browser tab General is left out: there is no close button.
  - Layout, after user feedback that the first version's options looked sloppy, modelled on Claude desktop and Windows
    11 Settings: content at most 720px wide and centred; titled groups, each a card of rows; a row is the label with a
    short description under it on the left and the control right-aligned, with hairline dividers. Controls are the
    app's own, in its tokens: a switch for on/off, a segmented control for two or three short choices, and a dropdown
    (listbox) for longer lists, such as the project picker. The picker sits in the Project page header ("Project:
    name ▾"), not among the settings.
  - Overrides are quiet: a setting that follows the app default shows nothing. An override shows "Overridden · Reset"
    by its label, Reset a text button; the app default is in their tooltip and in the control's accessible
    description. The UI names no file paths: the Project page says "Saved in the project, shared through git.", with
    `.featra/config.yaml` in its tooltip.
  - No repeated or idle text (user feedback): no section heading echoes its page title; a page with one group has no
    section heading; a description is shown only where it adds to the label; intros keep only what the user needs.
    A component test walks every page for these rules.
  - Short, standard wording, as in VS Code, Slack and Claude desktop (user feedback: "No need for all the extra words
    and flavor"): Close button "Minimize to tray" or "Quit" ("Minimize to Dock" on macOS); "Feature progress",
    "Require acceptance before Done", "Use a worktree per story", "Agent access to project knowledge" (Edit, Propose
    edits, Read only). The only descriptions left say what a label alone can't: knowledge covers "Glossary, decisions
    and ADRs.", and without a tray "No system tray, so closing quits." Intros: "Defaults for all projects." and
    "Saved in the project, shared through git."
  - App settings are `settings.json` in userData (`apps/desktop/src/settings-store.ts`): `{ theme, closeButton, work }`.
    The theme moved there from `ui-state.json`; a profile with no settings file yet takes its theme from there once.
    Reset App Data clears `settings.json` too; Clear Cache keeps it.
  - Work settings exist at both scopes: progress counts, Accept to be Done (`requireAccept`), worktrees, and agents and
    project knowledge. The app holds the defaults, equal to work-format's `DEFAULT_CONFIG`. A project overrides a
    setting exactly when its `.featra/config.yaml` sets the key; Reset deletes the key. Other config keys (stages,
    baseBranch, mcp…) are not app defaults and aren't shown yet.
  - `config.yaml` is edited through work-format (`setConfigValue`, `configOverrides`) with yaml's Document API:
    comments, key order and unknown keys are kept, but a trailing comment's alignment collapses to one space. A file
    that isn't valid is reported in Settings and never rewritten. `parseConfig` now also rejects non-boolean flags
    and an unknown `knowledge` value.
  - The current project, until STORY-19's project list (now superseded, see STORY-19 below): `FEATRA_PROJECT_DIR` if set (empty means none), else the
    nearest folder at or above the working folder that holds `.featra/`. The picker lists only that project, and main
    accepts project reads and writes only for it. E2E launches set `FEATRA_PROJECT_DIR=""` unless a test gives a
    temporary project, so no test touches this repo's own config.
  - The Close button applies at once (`lifecycle.setCloseToTray`): the tray icon exists only while close keeps
    Featra running, so main creates or destroys it when the setting changes. On macOS the choice reads "Minimize to
    Dock". With no tray (Linux without a StatusNotifier host) the setting shows Quit, disabled, with the reason.
  - The Keyboard shortcuts page is read-only and built from the menu model (`listShortcuts(menu)`), so it lists exactly
    the shortcuts the menu shows, by menu, with `shortcuts.ts` labels. Search matches every word against name, keys
    and area. Rebinding stays on the roadmap.
  - A project change shows at once and is then replaced by what the file holds (bug found in e2e: the radio waited for
    the IPC write and a click looked ignored; regression test in `ProjectPage.test.tsx`).
  - Code layout, per `docs/coding-standards.md` (user feedback): the shared controls are one file each in
    `packages/client/src/components/controls/` (`Switch`, `SegmentedControl`, `Dropdown`, `SettingRow`); the pages
    are one file each in `components/settings/`, with `SettingsView` only the page list and switch. `SettingRow` hands
    its control the label and description ids through a render prop, so the id scheme lives in one place. What
    Settings shows (pages, groups, choice and override wording) is plain data in `src/settings-pages.ts`; work-setting
    lookups go through `workSettingDef`. The stylesheet is `src/styles/` by area (tokens, base, shell, titlebar, menus,
    dialog, settings, controls), joined by `styles/index.css`; the built CSS has the same rules as before. The
    component tests are split by page under `test/components/settings/`.
- 2026-11-05 — Agents get tools through MCP, so they work with any MCP-capable agent, not only Claude or Codex. Agents
  driving the in-app browser is STORY-40 in M1b (FEAT-10). Desktop computer use goes on the roadmap. Both are off by
  default, because tool definitions cost context tokens on every turn.
- 2026-11-05 — Code follows `docs/coding-standards.md`: one concern per file, no monolith files (about 300 lines is the
  signal to split), shared controls in `components/controls/`, shared helpers in topic `utils/` modules, no one-off
  helper files. A story isn't ready for review until its changes follow it. Existing code is brought in line as it's
  touched (SettingsView and the stylesheet in STORY-20); `main.ts` is split by job in a FEAT-13 refactor.
- 2026-11-05 — Professional engineering standards apply to all code: `docs/coding-standards.md` (quality gate, structure,
  TypeScript, errors, security, review checklist), `docs/architecture.md` as the code map, and ADRs for every
  architecturally significant decision (`docs/adr/README.md`). Missing ADRs 0007–0013 were backfilled from this log.
- 2026-11-05 — Lint and format use OXC (oxlint and oxfmt), with a `pnpm check` pre-commit gate (ADR 0014). Built in
  STORY-41, after STORY-20 and before STORY-19.
- 2026-11-05 — Settings copy is short and standard, the way established desktop apps word it (for example "Minimize to
  tray" or "Quit"). There's no flavour text, and a description appears only where the label alone would mislead.
- 2026-11-05 — Remote control MVP (M2) goes over Tailscale, with an SSH tunnel to the local server as an alternative.
  We don't build on Claude's or Codex's own Remote Control: it belongs to the vendor's running process, not the
  session. Imported sessions are resumed in place (as `claude --resume` does), so their turns carry over to the
  vendor's own apps the way they do natively.
- 2026-11-06 — STORY-19 (switch, create and open projects):
  - The known projects are `projects.json` in `userData`, owned by main (`project-registry.ts`), with the current
    project and the last New Project location. Reset App Data keeps it. A folder that is gone is left out of the list
    but kept in the file, so it comes back with the folder. Folders compare without case on Windows and macOS.
  - The current project at startup: `FEATRA_PROJECT_DIR` if set (pinned for that run), else the stored current one if
    its folder is there, else the nearest folder holding `.featra/`. Main accepts project settings reads and writes
    only for known projects.
  - New Project… creates an empty folder and opens it. Setting up git and `.featra/` in it belongs to STORY-2 and
    STORY-33. The dialog checks the name as you type with the shared `projectNameError` (Windows' forbidden characters
    and reserved names on every platform, so a project moves between machines); main checks again. Location defaults
    to the last one used, else the folder the current project is in.
  - Shortcuts: New Project Ctrl+Shift+N (Ctrl+N stays New Chat), Open Folder Ctrl+O, Project Settings Ctrl+Shift+,.
    In a browser tab New Project and Open Folder are left out and their shortcuts ignored.
  - The switcher is the sidebar's first control, a `MenuButton`: known projects as a checked list, then New Project…,
    Open Folder…, Project Settings…. Project Settings… always opens Settings' Project page on the current project.
  - Switching re-keys Work and the chat list on the project folder, so their state starts fresh. The title bar shows
    "· name" after the view title; the window title stays "Featra · View". With no project, Work offers New Project…
    and Open Folder…. A switch or open that main refuses shows a "Can't Open Project" dialog with the reason.
  - E2E fakes only the OS folder dialog: tests queue the folders it returns (`queueFolderPicks`).
- 2026-11-06 — BUG-2 (tray restore focus in e2e): Windows' foreground lock refuses `focus()` to a process that didn't
  get the user's last input. A real tray click, tray-menu choice or Start-menu relaunch gives Featra that right; the
  e2e harness fakes those events, so it also fakes the grant (`e2e/foreground.ts`, user32's AllowSetForegroundWindow
  through PowerShell, test-only, no npm dependency). Product code is unchanged: it still has to call `show()` and
  `focus()` itself, and the tests prove it. Focus tests assert both Chromium's `isFocused()` and the OS foreground window
  (`windowInForeground`), because `isFocused()` can say true while another app is in front (user decision).
- 2026-11-06 — BUG-3 (e2e foreground grant under the lock): only the process that got the last input can pass on the
  foreground right, so BUG-2's AttachThreadInput grant failed whenever someone was using another app. The harness now
  sends a zero-distance mouse move (SendInput) before AllowSetForegroundWindow, which makes the helper the last-input
  process, as a real tray click makes Explorer. The user32 calls go to one long-lived PowerShell per test worker
  (`e2e/user32-helper.ps1`, about 8 ms a call) instead of one PowerShell per call. The two focus tests start a
  busy-user window (`e2e/busy-user.ps1`) that keeps getting input, so the lock is on in every run instead of only when
  someone happens to be at the desktop.
- 2026-11-07 — BUG-4 (WSLg tray restore): WSLg draws each Linux window as a Windows window (msrdc.exe). There
  `focus()` doesn't bring a shown window in front of a Windows app, and `minimize()` minimises the Windows window
  while Electron and X still report it shown, focused and not minimised. Showing a hidden window always brings it to
  the front. So under WSLg (`onWslg`: Linux with `WSL_DISTRO_NAME` set) `reveal()` hides a shown window and shows it
  again. Elsewhere it is unchanged. The cost, on WSLg only: each reveal of a shown window gives it a new Windows
  window, so its taskbar button can blink, and Windows may place it as a fresh window (the e2e tests don't check
  its position). Accepted, because otherwise the window can't come back at all. In the e2e tests under WSLg, being in front means Windows' foreground window is
  msrdc's "<title> (<distro>)" and is not minimised, as well as X's active window. The busy-user window runs there
  too, through WSL's interop. No foreground grant is needed under WSLg: msrdc took the foreground every time.
- 2026-11-06 — STORY-2 (open a folder and initialise Featra): the server's process model and protocol are ADR 0015.
  Smaller choices:
  - The offer is a non-modal banner at the top of Work ("Project setup"), not a dialog. Opening a folder never blocks
    on it, and "Not now" hides it for that project until Featra restarts. The full guided setup is STORY-33.
  - Featra init needs a git repository. A plain folder is offered Initialize Git first, then Initialize Featra, so
    cards always live in git.
  - Init writes each file with create-only (`wx`), so it never overwrites, even in a race. `docs/adr/README.md` is
    seeded only when init creates `docs/adr/` itself; a user's own ADR folder is left as it is.
  - The new `config.yaml` holds only `version: 1`, so every work setting follows the app-wide defaults until the user
    overrides it.
  - Git runs with `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE` and the other repo overrides removed from its env, so a
    caller's env (a git hook, for one) can't point it at another repository. A git error other than "not a git
    repository" (dubious ownership, for one) is shown as an error, not as an offer to run `git init`.
  - A server main stops (on quit) logs nothing: not the stop, nor the child's exit, stderr or messages after it. The
    stop is part of quitting, so "Quitting" stays the log's last line, right after the line that caused it (e2e checks
    both). A server that exits on its own is still logged with its exit code.
- 2026-11-06 — STORY-42 (init confirms what it created): after Featra init succeeds, Work shows a "Featra is set up"
  banner in place of the offer, listing what the server's `project.init` reported as Created and Kept (each list one
  wrapping line of paths; an empty list isn't shown). It is client state in memory only, kept per project until
  Dismiss. Nothing is stored to make "does not come back" hold across restarts: the confirmation exists only as the
  answer to an init in this run, and a project that is set up (`ready`) is never offered init again, so after Dismiss
  or a restart there is nothing that could bring it back. The e2e proves this with a relaunch.
- 2026-11-06 — STORY-42 rescoped to "Set up a project on one screen"; this replaces the entry above (the banner and
  its confirmation are gone). Decisions:
  - Two new server methods, `project.setupPlan` and `project.setup`, in their own file (`project-setup-plan.ts`), so
    STORY-3's server work doesn't collide. `project.gitInit` and `project.init` stay on the server, unused by the
    client, rather than being changed under STORY-3. `FEATRA_SCAFFOLD` is unchanged; the setup items map ids to its
    entries plus a starter `.gitignore` (`work-format/setup-items.ts`).
  - The setup ids, plan shape and params live in `setup-plan.ts`, apart from the items, so the preload bundle stays
    free of the scaffold's YAML dependency (the preload-bundle test caught it).
  - The client sends the ticked items and the kept ones; the server adds the required ones. Asking for kept items
    lets the result list them as Kept. A `.gitignore` that exists isn't offered or sent: the user's own is never
    merged into.
  - Workflow settings changed on the page are held until Set up, then written through the same `setProjectValue`
    storage Project settings uses, once `.featra/config.yaml` exists. A failed write shows on the result step; setup
    itself has already succeeded.
  - Skip lasts per project until Featra restarts, like STORY-2's Not now. Done closes the page for the project; it
    comes back only from Project settings > "Set up project", which switches to that project first if needed and
    opens Work.
  - The page is its own component (`ProjectSetupPage` + `useSetupPage`), with its sections in an array so STORY-33 can
    add more. WorkView only picks the page or the list. The page carries Work's `data-view`/`data-project` marks.
  - A project the server can't check shows the page with the error, Try again and Skip; a failed Set up keeps the
    page with the error so the user can retry.
  - After STORY-3 merged, WorkView shows this page or STORY-3's Work list, never both: the setup offer that sat above
    the list is gone. Done on the result step shows the list (its empty state when there are no cards).
- 2026-11-06 — STORY-3 (Work list from owner copies): the index, watching, push frames and stale-copy rules are ADR
  0016 (rules approved by the Dev Lead). Smaller choices:
  - The list replaces Work's placeholder below the setup offer. Epics start open and features start closed; what the
    user opened stays open when a new list arrives. Changing the filter starts the epics open again.
  - Filter chips show how many features each would show ("In progress · 1"). A feature can count under more than one.
    Epics left with no matching feature are hidden; an epic's own count is not filtered.
  - Features and stories are rows of one ARIA table per epic, so story rows share the feature columns. The caret column
    is spacing, hidden from assistive tech.
  - Feature statuses read as Draft, Approved, In progress, Done and Cancelled; a story's stage shows as written in the
    card. Empty counts and a missing PR show "—".
  - A stale copy is a banner above the list with Apply to owner and Discard, and the card's row carries an "Edited
    elsewhere" flag. A refusal (a conflict, an owner not
    checked out) shows on that banner; nothing is written.
  - When the connection to the server drops, the list keeps the last one it had and says why, then watches again.

## 2026-11-06 — Project setup is one guided page, built in FEAT-2

The user found STORY-2's setup banner bare, so STORY-42 replaces it with a full-page "Set up project" screen in Work.
On that screen, git, `.featra/`, each knowledge file, a starter `.gitignore` and the Workflow settings are chosen
together and applied with one action. Git still runs first, because cards need it, but the user never sees separate
steps. STORY-33 later adds its sections (artifacts, acceptance proof, role presets, agent instructions) to this page.

## 2026-11-07 — Tests run off the user's desktop, on GitHub Actions

E2e runs that take focus clashed with the user working on their only PC. So:

- The repo becomes public as `MPiland/featra`. Public repos get unlimited free minutes on standard runners. Before the
  first push, the history is checked for secrets, personal paths and email.
- CI runs Windows e2e, Ubuntu e2e (under Xvfb with a window manager) and the unit tests. All must pass before a PR can
  merge to main (branch protection), and the user's Accept is still required.
- The Dev Lead may push branches to this repo, never force and never directly to main. No other remote is pushed to.
- WSLg was only how we tested Linux, not a supported platform. Linux runs move to Xvfb on Ubuntu, both locally in WSL
  and on CI. WSLg comes off the acceptance criteria, including BUG-4's.
- BUG-4 keeps its counts on CI: 150 Windows tray runs and 20 full Linux runs, with assertions unchanged.
- A local Windows VM is the fallback only if the Windows foreground tests can't pass on GitHub's runners.

## 2026-11-07 — History rewritten before going public

Before the first push, the history was rewritten once with git filter-repo, in a separate clone. Personal paths are
masked (the user name in the spike results and docs, and `D:\dev\manager` in a mockup, a history-only cache file and
BUG-4's harness test). Every commit's author and committer email is now the user's GitHub noreply address, which all
future commits use too. Local branches were moved onto the rewritten history, and branches already merged under the
old history were deleted. The repo is public at https://github.com/MPiland/featra.

## 2026-11-07 — BUG-5: card edits stay fast on a busy PC

BUG-5 had two causes. The first is a race in the work watch: a listener that joins as the last one leaves never gets
pushes. That broke CI. The second is speed. Each rescan ran about 4 git commands in series, which takes 1.5–2.7 s
when other sessions load the PC. Featra normally runs next to many agents, so the user chose to fix the speed inside
BUG-5: a card-only edit rescans from disk and reuses git state unless refs, HEAD or worktrees changed (ADR 0016 is
amended). STORY-3's 1 s and 2 s criteria stay as written. The unit-test time limit goes from vitest's 5 s default to
30 s, because it only catches hung tests and slow but correct tests failed under load.

BUG-5 lands through STORY-43's branch, since main has no CI workflows until FEAT-18 merges.

## 2026-11-08 — BUG-6: the server's own writes reuse the watch's git answers

BUG-6's cause was serial git starts. Under the full parallel unit run, each git start takes 150–1100 ms. Apply ran
about nine in a row: a full scan, the restore, and then a refresh that forced git again, though writing a card and
`git restore` change no ref, HEAD or worktree. That took 2.1–3.3 s. A new watch's first scan ran four rounds and
took 1.2–2.6 s. Both missed the AC6 test's 2 s wait. Now apply, discard and card edits scan through the watch both
before and after they write, and reuse its git part unless a git target fired. A fresh scan reads every rev's card
tree and the missing blobs through one `cat-file --batch`, so it takes three rounds. Apply now runs one git command
and answers in 0.35–0.7 s, and the first watch answer takes 0.8–1.0 s. ADR 0016 and ADR 0017 are amended. The test
and its 2 s wait are unchanged.

Reuse is only safe if every git change fires a git target, and removing a worktree did not. Git deletes
`worktrees/<name>` as one folder, which the `HEAD`/`gitdir` name filter dropped. Windows also keeps reporting a
deleted folder under a recursive watch by its absolute path, and each of those events reset the 50 ms settle, so the
rescan never ran. Each worktree's folder, and the `worktrees` folder itself, now count as git targets. An event that
names the watched folder itself closes that watch, like a watcher error. Tests for both cases failed before the fix.

## 2026-11-08 — Unit soaks run on CI's Windows runner

BUG-6's AC2 asked for 50 full `pnpm test:unit` runs in a row on Windows. On the user's PC, AC6's only failure in the
timed soak came during a stall of the whole machine: for 4.4 s no git returned in any of the 8 test processes. Cutting
a git round would not have saved it, and the 2 s wait is what STORY-3 promises. So the user moved AC2's 50 runs to CI's
Windows runner, the same as the e2e soaks, with the 2 s wait and every assertion unchanged. `soak.yml` now repeats
the whole unit suite too (`soak/windows/unit/50`), stops at the first failing run and keeps every run's output.

## 2026-11-08 — FEAT-3 shaped: sessions, roles, approvals and decision logging

- STORY-5 is split into three stories: start and stream a chat (STORY-5), inline tool approvals (STORY-45) and agent
  questions as cards (STORY-46). Moving waiting items to the Inbox is STORY-7. Why: each one is a separate behavior the
  user can accept on its own, and the original card was too big for one PR.
- Chats survive a restart (STORY-44). Featra keeps a small index (session id, title, project, role) in app data,
  reads the transcript from Claude's own session file and resumes through the SDK. Rejected: chats that last only
  until quit.
- A role's prompt is appended to Claude Code's system prompt, so CLAUDE.md, skills and hooks still apply.
- Permission mode is per role. All five built-in roles start at Ask. Rejected: one global Ask with no role field.
- Agents decide what to log, through the Featra MCP's `log_decision` and `defer_question` (STORY-47). Each entry
  records the decision, why it was made, the alternatives rejected, and the session and card. The chat shows
  "Logged to decisions.md" with Undo. Why: the user wants a later agent to understand why a choice was made, and
  logging every answer would bury the real decisions under trivia. Rejected: a "Save as decision" box on each
  question card, and logging every answer. The rule taught in the tool descriptions is modelled on the escalation
  list in artificer-toolkit's AGENTS.md.
- The Featra MCP server (`packages/mcp`) is built in FEAT-3 (STORY-47), and FEAT-4 adds `draft_cards` to it. Before
  this, no card built it.
- An approval or question moves to the Inbox after 10 minutes, set in Settings › App. Why: by then the person is
  away, not just busy elsewhere on the PC. Desktop notifications fire at once when Featra isn't focused, and can be
  turned off. Rejected: a 2-minute wait.
- Roles live in committed `.featra/roles/*.md`. The five built-in roles stay built in until edited, so they keep
  getting Featra's prompt updates. Users can create, duplicate, rename and delete their own roles.
- Provider agent definitions are read live as roles, one reader per provider: Claude's `.claude/agents/*.md` and
  Codex's `.codex/agents/*.toml`, project and user level. Featra never writes to them. Customize copies one into
  `.featra/roles/`. Both readers ship in M1; until Codex sessions exist, a Codex role starts a Claude session with
  its prompt, and its model falls back to the Claude default. This amends the 2026-11-04 entry: Codex sessions are
  still M2, but reading Codex roles is M1. Other providers get a reader when they document an agent format.
- FEAT-3's tests fake the Agent SDK at the package boundary, and Featra's own session code runs for real.
- FEAT-3 gets a feature branch, and each story gets its own worktree.

## 2026-11-08 — STORY-5: start a chat from a role and stream it

- Built-in role models and efforts: Researcher sonnet/medium, Analyst/Refiner opus/high, Dev Lead opus/high,
  Developer sonnet/high, QA sonnet/medium (see `work-format/roles`). Why: shaping and orchestration want the strongest
  model; research, building and checking run longest, so they use the faster one. STORY-6 makes them editable.
- The agent gets Featra's environment minus `ELECTRON_RUN_AS_NODE`. Why: the user's `claude` must see their own PATH,
  proxy and config variables, and that one variable would make an Electron-launched `claude` act as plain Node.
- Logged out is read only from the SDK's `error: "authentication_failed"`, never from a credential file. The copy points to `claude` in a terminal and offers no login. Why: Featra never handles a vendor
  login (ADR 0007).
- The agent starts on the chat's first message, not on New chat. Why: an empty chat costs nothing and a missing or
  logged-out `claude` is reported where the user is looking, under their message.
- Subagent (Task) messages are left out of the transcript; the Task call shows as one tool row. Why: their text would
  interleave with the main reply. A later story can open a subagent's transcript.
- Chats live in the server's memory until STORY-44 stores them.
- The Agent SDK is external to the desktop bundle and loaded with a dynamic `import()` on first use. Why: it ships its
  own `claude` binary lookup and native pieces that bundling breaks, and startup shouldn't pay for it. Its licence is
  not MIT; ADR 0007 already accepted it.
- The chat view isn't in navigation history or the sidebar's chat list yet; STORY-21 adds both. Opening any sidebar
  entry leaves the chat. The sidebar gets the New chat button now, above Work.
- The client keeps a `chat.event` push that arrives before the `chat.watch` answer and applies it after the log, and
  drops a malformed push. Both were bugs found by tests: the push was lost, and a malformed one wiped the chat.
- The installed SDK's `canUseTool` also takes a `requestId`; the test fakes pass one.

### Review fixes (PR #7)

- Logged out no longer matches login phrases in the result or the reply; only `authentication_failed` counts. Why: a
  reply that mentions logging in (or a failure that does) was hidden behind the logged-out line. A failed result now
  shows its own message.
- The copy is one short sentence each: "Claude Code isn't installed." and "Claude Code isn't logged in. Run claude in a
  terminal to log in." Why: short standard UI copy.
- The server's chat copy (`CHAT_MESSAGES`) lives in `work-format/chat-events`; the client's own labels stay in
  `chats.ts`. Why: the server, the tests and the e2e journey share the refusals, so one place keeps them from drifting.
- Stop only marks a turn that is running: before the agent starts it ends the turn as stopped and the next message
  starts afresh; after the turn ended it does nothing. Why: a Stop during the lookup or at a turn's end left a flag
  set, and the next turn ended "Stopped".
- A failure outside the stream (the `claude` lookup throwing) ends the turn as failed. Why: the rejection was left
  unhandled and the turn never ended.
- A watcher that throws is logged and the chat carries on. Why: one broken socket shouldn't end a chat for every view.
- A tool request cut short by Stop or close shows as stopped on its row, not Denied. Why: the user stopped it; nothing
  denied it.
- A project the user closes ends its chats, and `chat.event` pushes check the project is still open. Why: like
  `work.watch` and `card.view`, a page may only act on open projects.
- A failed Stop shows its error in the chat view. Why: it was swallowed, so the user didn't know Stop hadn't happened.
- `claude-locate` reads a Windows lookup's paths with `path.win32` on every host. Why: on Linux the host `join` made
  `C:\npm/node_modules/...`, so CI couldn't follow the npm shim (the same class of bug as `copyName`).
- The chat header reads "model · effort · Ask", like the role picker. Why: the parts ran together as "sonnethighAsk".
- 2026-11-09, user decision ("Add New chat to list"): the sidebar keeps New chat above Work, and STORY-18's shell
  journey (`e2e/shell.spec.ts`, both sidebar checks) and `app.test.tsx` expect it. Why: the PR changed the sidebar on purpose; the tests
  follow the intended sidebar, with every other check left as it was.
- The located `claude` path is used as `where`/`which` print it, not canonicalized. Why: it is what the user's shell
  runs, and it is only spawned, so an 8.3 short or long form names the same file; a `realpath` adds a filesystem call
  and changes nothing. The chat e2e names its stand-in with `realpathSync.native`, as `where` does, so its exact
  options check holds on Windows runners whose temp folder is a short path.

## 2026-11-09 — STORY-21: chat list grouped by provider

- The server builds each chat's row (`ChatSummary`, `work-format/chat-list`) from the same events as its log, and
  pushes the project's list over `chat.list` (ADR 0018). Why: one copy of the rules, and the client never folds every
  chat's log just to draw the sidebar.
- A row's title is the first line of the user's first message, cut to 60 characters; before that the row shows the
  role's name. Why: the first message is what the chat is about, and a new chat still needs a name.
- Groups come from the registered adapters, each with its own `name` and `installed()`; a provider shows when it is
  installed or still has chats. Why: AC2 says not to hard-code Claude, and a chat never goes missing from the list.
- Waiting: a turn that ends done or failed waits for the user's reply; one the user stopped doesn't; a message clears
  it. A streamed delta changes no row, so it pushes no list. Why: "waiting" means the agent is done and the user has
  to act; after Stop the user already acted. STORY-45 and STORY-46 add their reasons to `WaitReason`.
- File > New Chat (Ctrl+N, ⌘N on macOS) is the File menu's first item, then a separator, then New Project…, Open
  Folder…, a separator and the rest, unchanged. A browser tab leaves New Chat out and keeps Ctrl+N for the browser.
  This follows the user-approved AC4, decided by the Dev Lead. Six tests that listed the File menu or Ctrl+N were
  updated to it, every other check unchanged: `shortcuts.test.ts` (Ctrl+N is New Chat), `ShortcutsPage.test.tsx`
  (newChat listed), `menu.test.tsx` (New Chat in the PC and macOS lists, one more ArrowDown), `e2e/projects.spec.ts`
  (`slice(1, 5)`), and `projects.test.tsx` "uses Cmd on macOS" (`slice(1, 4)` with the same three labels, plus item 0
  is "New Chat⌘N", so the start of the File menu stays fully checked).
- New Chat without a project opens Work, where the user can open one. Why: the chat needs a project to run in.
- Chats join Back/Forward history (`chat:<id>` entries), as STORY-5 said STORY-21 would. Opening a chat from the list
  is one navigation, like a sidebar view.
- The list holds this run's chats; STORY-44 saves and loads the manager's chat map and rows.
- The e2e chat journeys share the stand-in `claude` setup (`e2e/agent.ts`). Why: two specs copying it would drift.

### Review fixes (PR #8)

- `chat.list` looks for the providers again on each push, not once per watch, and sends only the newest push. Why:
  a `claude` installed after launch never showed its group. The lookup is one PATH search per list change (a chat
  starting, a message, a turn ending), which is cheap; sending only the newest keeps a slow lookup from sending an
  older list last.
- Switching project leaves the old project's chats: a chat in front gives way to Work, and the history drops the
  old project's chat entries (`leaveChats`). Why: a bug. The chat stayed in front over the new project and Back
  reopened a chat the new project doesn't have. Regression test in `chat-list.test.tsx`.
- The "no group for a provider that isn't installed" test waits until the list has arrived. Why: it could pass
  before the list loaded; it now fails when the filter on `installed` is taken out.
- Seen while building, not caused by this story: `ws-work.test.ts` (card.watch, "No matching frame in 2000 ms") and
  `card-pane.test.tsx` ("opens beside the list…") each failed once under a full parallel run and passed on retry.
  On the PR's first CI run, E2E (Ubuntu) failed once in `settings.spec.ts` (keyboard theme change): `settings.json`
  was read before it was first written (ENOENT inside `expect.poll`).

## 2026-11-09 — STORY-44: chats come back after a restart

- The transcript is read with the Agent SDK's own session reader (`getSessionInfo`, `getSessionMessages`), not by
  parsing Claude's `.jsonl` files. Why: the format and location are Claude's; the SDK keeps up with them, skips corrupt
  lines, and reading runs no agent, so it costs no tokens. It sits behind `ProviderAdapter.history`, so the manager and
  the protocol name no provider.
- `chats.json` in the app's data folder holds each chat's project, session id and row. The desktop passes the folder
  to the server as `FEATRA_DATA_DIR`. Why: AC1, and the server owns the chats. `json-store` moved from the desktop to
  `@featra/server/json-store` so both use one atomic writer.
- Reset App Data keeps the chats. Why: it resets settings and window state; chats are the user's work, and their
  transcripts live in Claude's own files, which Featra never deletes.
- A restored chat is listed at once but read only when opened. Why: a long chat list shouldn't read every session file
  at start-up. Turns read back from history end as done; a stopped or failed turn isn't recorded in the file.
- A chat whose session file is gone stays listed, shows "This chat's history is gone." with a New chat button (same
  role, same project), and hides the composer; the server refuses a message to it. Why: AC4; the user sees why, and
  the chat doesn't silently start a new session under the old title.
- A closed project's chats are kept (saved, out of the list) and come back when it is opened again. Why: closing a
  project isn't deleting its chats.
- A new session id is saved but pushes no list. Why: the row doesn't show it, and STORY-21 says a push is a row change.
- Tests fake only `query`, the clock and Claude's folder: `CLAUDE_CONFIG_DIR` points the real reader at a temp folder,
  and test helpers (`claude-sessions.ts`) and the E2E fake SDK write session files there as Claude does. The fake SDK
  only writes when `CLAUDE_CONFIG_DIR` is set and logs `resume` only when it is set, so other journeys are unchanged.
- `chat-manager.ts` stays under 300 lines: saving and the history read live in `chat-store.ts`, and the list's
  watchers in `chat-list-watch.ts`.

### Review fixes (PR #9)

- `chats.json` is read strictly (`JsonStore.read`): a missing file is no chats, one that isn't JSON is renamed to
  `chats.json.bad` and the app starts afresh, and any other read error (EBUSY from antivirus, EACCES) is logged and the
  file is not saved over that run; the run's chats stay in memory. Why: a bug. One locked read at start-up read as "no
  chats", and the next save wiped every saved chat. The desktop's own stores keep the lenient `load`: they are
  settings, and they load at start-up where a rejection would stop the app. Regression tests in `chat-restore.test.ts`.
- Chats compare project folders through `projectKey`, exported from `allowed-projects.ts`, so `D:\Dev\Foo` and
  `d:\dev\foo` are one project on Windows and macOS. Why: a bug; a project reopened under another case showed no chats.
- A session id is saved once the agent answers, not on `started`. Why: a bug. A chat stopped, or an app that crashed,
  before Claude wrote the session came back as "history is gone"; it now comes back as a fresh chat.
- `chat.list` waits for the saved chats to be read before it answers (`ChatManager.ready`). Why: a bug. On a slow
  disk the first list after a restart came back empty. Regression test in `ws-chat-restore.test.ts`.
- The E2E fake SDK names a session's folder after the cwd's real path (`realpathSync.native`), as Claude does. Why: the
  fake was wrong, not the product. On the Windows runner the temp folder is an 8.3 short path (`RUNNER~1`); the SDK's
  reader spells it out in full before it looks for the session, so it never found the fake's file and the restored
  chat read as gone. Checked locally against the real reader under a short path: the old fake's session is not found,
  the new one's is.
- Known limits, not changed here: restored chats load before their project is opened (the API still gates them with
  `allow`), and the session file is read whole, with no size cap.

## 2026-11-09 — STORY-45: inline tool approvals

- Allow for this chat is kept in the server's memory only, per chat, and ends with the chat's agent (Stop leaves it;
  closing the chat or its project, or a restart, forgets it). Featra doesn't pass the SDK's `updatedPermissions`
  (superseded below: a provider's rule, for its session only). Why:
  the brief; nothing Featra does should write to the user's own Claude settings, and a rule outliving the chat would
  allow calls the user never saw.
- (Superseded below.) Allow for this chat matches a shell tool (Bash, PowerShell) by its exact command, and any other
  tool by its name.
  Why: allowing `npm test` must not allow `rm -rf .`; for the file and web tools the name is the permission the user
  is thinking of, and a per-path rule would ask again on every file.
- A call the SDK marks `suppressAlwaysAllowRule` is never covered by a rule and offers no Allow for this chat; the
  server refuses one (`onceOnly`). A request that doesn't say (`forChat` missing on the wire) offers none either. Why:
  the SDK says those calls may only be allowed once; the safe default is to ask.
- `defaultToNo` is ignored: no button is focused for the user. Why: focusing Allow or Deny would make Enter answer for
  them.
- An unanswered request: Stop cancels it through the SDK's abort signal (`approval-cancelled`) and the row shows
  Stopped; the SDK cancelling it on its own shows Cancelled; closing the chat ends it quietly; after a restart, a call
  with no result in a finished turn shows Cancelled. Never Denied, since the user didn't deny it. The agent is told
  "The request was cancelled before the user answered." Why: the brief.
- The waiting reason stays in work-format: `AskReason` (`"approval"`, STORY-46 adds a question) and `ChatRow.asks`
  beside the row. The oldest open request sets `waiting`; a saved or restored row waits on a reply, never a request.
  Why: the STORY-21 seam, extended so STORY-46 adds one reason and one event, nothing in the list or saving.
- `tool-allowed` carries the tool's name and input, like `tool-denied`. Why: a bug found in testing. The SDK's
  permission callback can run before its assistant message reaches the chat, and an Allow for this chat that arrived
  first was dropped, so the row showed no mark. Regression test in `chat-approvals.test.ts`.
- A denied call shows the user's reason on its row. Why: the user sees what the agent was told.
- STORY-7 seam: `SDK_PERMISSION_MODES` maps each role's `PermissionMode` to the SDK's; only `ask` exists until STORY-7
  adds more. STORY-46 seam: `AskReason` and `nextAsks`.
- `chat-manager.ts` stays under 300 lines: the approval desk is `approval-desk.ts`, `ChatError` is `chat-error.ts`,
  and the manager's interfaces are `chat-manager-types.ts`.

### STORY-5 checks changed (follows STORY-45 AC1–2, decided by the Dev Lead)

STORY-5's auto-deny existed only until this story; STORY-45 AC1–2 replace it with the user's answer.

- `packages/server/test/chat-session.test.ts` (AC5). Old: "until approvals exist, a tool that needs one is denied";
  `canUseTool` answered with no user action, `{ behavior: "deny", message: CHAT_MESSAGES.denied }`, and the row
  `denied: true` with result `CHAT_MESSAGES.denied`. New: "a tool that needs approval, denied by the user, shows as
  denied"; the user denies through `manager.approve`, `{ behavior: "deny", message: denyMessage() }`, and the row
  `denied: true` with result `denyMessage()`.
- `apps/desktop/e2e/chat.spec.ts`. Old: title "…denies what needs approval…"; the Bash row read `Bashnpm testDenied`
  with no user action and the log showed `CHAT_MESSAGES.denied`. New: title "…asks before a tool that needs
  approval…"; the user clicks Deny in the inline prompt, then the row reads `Bashnpm testDenied` and the log shows
  `denyMessage()`.
- `CHAT_MESSAGES.denied` ("Featra can't ask for approval yet…") is removed; grep found no other use.

### Review fixes (PR #10)

Each fix has a regression test in `packages/server/test/chat-approvals-review.test.ts` that failed before it.

- Allow for this chat on a shell tool keys on the whole input except `description`, `timeout` and
  `run_in_background` (`SHELL_FIELDS_IGNORED`), as sorted-key JSON. Why: a rule on `npm test` covered the same command
  with `dangerouslyDisableSandbox: true`. Fail closed: any field not known to be harmless, including one the SDK adds
  later, changes the key, so the user is asked again. The SDK's tool input types couldn't be read in this session, so
  the ignored list is only the fields known not to change what runs.
- The same tool call asked again (same id) ends the first request with `APPROVAL_CANCELLED` and no event, then waits
  on the second. Why: the first caller hung forever.
- The agent failing aborts the turn before its events are relayed. Why: a request it was waiting on stayed pending,
  so the chat kept waiting on an approval nobody could answer.
- A request ended by Stop, the SDK's signal or the chat closing denies with `interrupt: true`. Why: the agent was free
  to try another step after the user stopped it. The earlier Stop, cancel and close checks in `chat-approvals.test.ts`
  now also expect `interrupt: true` (strengthened, not weakened).
- The desk checks a stopped turn before the chat's rules, and offers Allow for this chat only when the request says
  `forChat: true`. Why: a rule allowed a call after Stop, and a request that didn't say defaulted to offering it.

### Allow for this chat: the provider's rule first (decided by the user, 2026-11-09)

The user decided the scope of Allow for this chat after the PR #10 review; it replaces "any other tool by its name".

- The provider's own rule comes first. When the provider suggests a rule for a request, Allow for this chat applies
  it for this session only, and the provider does the matching. Why: the provider knows its own tools' permission
  shapes (prefixes like `npm test:*`, domains) better than Featra can, and its matching stays in step with it.
- It is an optional capability of the adapter seam: `ToolRequest.suggested` (`rule`, opaque to shared code, and a
  `covers` line), answered by `ToolDecision.rule`. Why: every provider must work; Codex (M2) fills it in later, and
  nothing Claude-specific is in the desk, the manager or work-format.
- Claude: the SDK's `canUseTool` `suggestions` are `PermissionUpdate`s (checked against the SDK's TypeScript reference
  and permissions docs, and typechecked against the installed SDK's `PermissionUpdate`). Bash suggestions name the
  `localSettings` destination, which writes `.claude/settings.local.json`. Featra keeps only `addRules` updates with
  `behavior: "allow"`, sends them back as `updatedPermissions` with their rules unchanged but `destination: "session"`
  ("Current session only"), and drops `setMode`, `addDirectories` and the rest. Why: never write the user's Claude
  settings, and Allow for this chat never widens more than a rule (a mode change would allow every edit). The SDK
  checks allow rules before `canUseTool`, so a later matching call is allowed without reaching Featra.
- `suppressAlwaysAllowRule` still turns Allow for this chat off. The SDK documents it as "don't offer a persistent
  always-allow choice for this request". A session rule isn't written anywhere, but for the user it is still an
  always-allow for the rest of the chat, and the docs don't say the flag only concerns settings files. Fail closed:
  such a call offers only Allow and Deny, and no rule (the provider's or Featra's) covers it.
- Without a suggestion, Featra's own rule (`chatRule`, `work-format/chat-rules.ts`): a shell tool by the exact command
  plus every field that changes how it runs; Write and Edit only for paths inside the chat's working folder, never
  under `.git` or `.claude` at any depth, with `..` resolved first, `~` and drive-relative paths treated as outside,
  and Windows paths compared without case; WebFetch per domain (http and https only); MCP tools per tool. Any other
  tool has no rule, so Allow for this chat isn't offered and it is always asked about. Why: the user's list; anything
  Featra can't place fails closed. Links are resolved first (superseded below: "Allow for this chat: Write and Edit
  decide on real paths").
- Copy: the `approval` event carries `covers`, a short line built from the rule ("npm test commands", "This command:
  npm test", "Edits in this folder", "Fetches from example.com"), shown as the Allow for this chat button's
  description. It replaces the client's `chatRuleText`. Why: the user's copy decision; the server knows which rule
  applies, the client doesn't.
- This PR's own earlier checks that changed with the decision: `work-format/test/approvals.test.ts` keyed any
  non-shell tool by name (`chatRuleKey("Write", a)` equal to `chatRuleKey("Write", b)`) and said "Bash: npm test, in
  this chat"; those moved to `chat-rules.test.ts` with the new rules. The client check of the button's description
  and the server checks of the `approval` event now expect `covers`.
- Tests: `work-format/test/chat-rules.test.ts` (inside, outside, `.git`, `.claude`, `..` traversal, Windows paths,
  domains, MCP, unknown tools), `server/test/claude-rules.test.ts`, and `server/test/chat-approvals-suggested.test.ts`
  (Claude's suggestion passed back as a session rule; a later matching call never reaches Featra's prompt, since the
  fake SDK applies session rules as Claude does).

### Allow for this chat: Write and Edit decide on real paths (decided by the user, 2026-11-09)

The user sent STORY-45 back over the symlink limit: a link inside the working folder that points outside it was
covered by Featra's own Write and Edit rule, which checked the path as written.

- The rule now decides on real paths. The server resolves the target's real path (for a new file, its nearest existing
  folder's, with the rest appended) and the working folder's. Covered only when the real path is inside the folder's
  real path and outside its `.git` and `.claude`, and the path as written doesn't name `.git` or `.claude` either (a
  `.claude` that is itself a link still holds Claude's settings). Why: the user's decision; the rule must cover where
  the write lands, not what the path reads as.
- Work-format stays pure: `insideFolder` and `chatRule` take an optional `RealPath` resolver, and the server's
  `real-path.ts` supplies it (`realpathSync.native`). The approval desk passes it both when it offers the rule and when
  it matches a later call. Why: an injected resolver keeps the rule in one place and testable with a fake disk, rather
  than moving the check server-side and splitting it in two.
- Fails closed: a path that can't be resolved, a link whose target is gone (a write through it would create the target
  wherever it points), or a path with `..` (the OS and the tool may resolve `..` around a link differently) gets no
  rule, so the call is asked about.
- Known gap: the check runs when the call is asked about, so a link swapped between the check and the write
  (time-of-check to time-of-use) isn't caught. Claude's own sandbox and settings still apply.
- Tests: `server/test/chat-approvals-symlink.test.ts`, with real links in temp folders through the real desk (a folder
  link to outside, also after Allow for this chat on the folder; a file link to outside; a link into `.git`; a link
  whose target is gone; `..`; a link to a folder inside the project and a new file under it; a working folder reached
  through a link). Folder links are junctions on Windows, which need no privileges; the file link case is skipped where
  the system needs privileges to make one. `work-format/test/chat-rules.test.ts` covers the rule with a fake resolver.

### Role permission modes start from the provider's own settings (decided by the user, 2026-11-09)

Recorded for STORY-6, which builds it; STORY-45's AC3 (the five built-in roles default to Ask) is unchanged.

- A role starts in the permission mode the provider's own settings already use: Claude's `permissions.defaultMode`, or
  Codex's `approval_policy` and `sandbox_mode` (and its trusted-project entry). Project-level and user-level settings
  both count. With no setting, the role starts on Ask. Why: the user has already chosen how much the agent may do in
  that tool; Featra follows it rather than asking again.
- Featra reads those settings live and never writes them. It never reads credential files
  (`~/.claude/.credentials.json`, `~/.codex/auth.json`).
- Full-access modes (Claude `bypassPermissions`; Codex `never` with `danger-full-access`) are honoured, with a warning
  mark in the composer. Built-in roles never start in one on their own.
- Mode names (decided by the user, 2026-11-09): the composer's mode picker uses each provider's own mode names:
  Claude's `default`, `acceptEdits`, `plan`, `auto` and `bypassPermissions`; Codex's approval policy plus sandbox. It
  shows where the mode came from ("auto · from Claude settings"). There is no Featra-wide common set of modes. Why:
  the names match what the user already sees and sets in each provider, and a common set would hide differences
  between them.

## 2026-11-09 — STORY-46: agent questions as cards

- A question is a card on its call's own tool row (`ChatItem.question`), not a new item kind, and the AskUserQuestion
  call still has its `tool` event. Why: the SDK's callback can run before or after its assistant message, and the row
  already handles either order, Stop, a restart and a late cancel; a second item would need all of that again.
- Questions are provider neutral (`work-format/questions`: `Question`, `Answers`), and the Claude format (answers keyed
  by question text, several choices joined with ", ") lives only in `claude-question.ts`. Why: Codex adds its own
  mapping without touching the card, the events or the desk (the brief).
- Answers are `question text -> string[]` on the wire and in the log, not Claude's joined string. Why: the collapsed
  card lists each choice, and a label with a comma in it stays one choice until the adapter joins them.
- One desk, one `hold`, for approvals and questions; the provider seam gets a second handler, `ask`, beside `approve`.
  Why: they end the same ways (answer, Stop, the SDK's signal, the chat closing, the same call asked again), so the
  rules stay in one place and one test file of cancel cases covers both.
- A question ends like an unanswered approval: `approval-cancelled`, and the agent is told `APPROVAL_CANCELLED` with
  `interrupt: true`. Why: no new event for what means the same; the row shows Stopped or Cancelled, never Answered.
- A question reads as waiting (`WaitReason` `"question"`) through the same `nextAsks`, so the STORY-21 dot, saving and
  `idleSummary` needed no change. A restored chat never waits on a question, for the reason it never waits on an approval.
- `chat.answer` takes only answers that answer every question as it asks (`validAnswers`); otherwise it is refused
  (`badAnswer`) and the question keeps waiting. Why: the agent must never be handed an empty or a double answer, and the
  client's Submit is disabled on the same rule, so the server's check is for any other client.
- Other is a text field under each question, always there. For a single choice, typing in it replaces the picked option
  and picking an option clears it; for several, it adds to the ticked options. Why: one field is one gesture, and the
  user's own words win only when they wrote some.
- A call AskUserQuestion makes with questions Featra can't show (none, a blank label or question, two questions with
  one text, two options of one question with one label) is denied at once, without asking the user, and the agent is
  told to ask again with valid, distinct questions and options. Why: Allow ran the tool with no answers. Review fix;
  the Dev Lead approved it.
- Changed assertion: `packages/server/test/chat-questions.test.ts` (was line 88, "asks about a call whose questions it
  can't show as an ordinary approval") now asserts the immediate deny, no approval or question event and no waiting
  chat. Reason: Allow sent no answers.
- A `question-answered` event whose answers aren't all lists of text is rejected whole, not trimmed. Why: dropping an
  answer silently showed an answered card with less than the user chose.
- The card stays busy after a taken answer until `question-answered` replaces it. Why: a second Enter could send twice.
- Multi-select answers reach the agent joined with ", " (Claude's format), so a comma inside a label is ambiguous to
  it; noted in ADR 0018.
- There is no skip button. Stop is how the user declines to answer. Why: not in the story; a skip would need a
  product decision on what the agent is told.
- The card has no keyboard shortcut of its own: native radios, checkboxes, text fields and a form, so Tab and Enter work
  as everywhere. Enter in an Other field submits only once every question is answered.
- `tool-summary` shows the first question as the call's summary. Why: a cancelled or stopped question falls back to a
  plain row, which would otherwise show only the tool's name.
- `packages/server/test/chat-stop.test.ts`: its hand-built `SessionOptions` gained the new required `ask`. No assertion
  changed.

## 2026-11-09 — STORY-6: built-in, custom and provider roles

Roles come from three places, listed by the server's role registry and edited only in `.featra/roles/`.

- **Every role runs on Claude in M1, so Claude's settings name the mode, even for a Codex-origin role.** Why: ADR 0018
  has no Codex adapter yet, so the permission mode that matters is the one the SDK is given. The Codex reader exists
  and is tested but its mode is not used until a Codex adapter does.
- **A role file has no permission field.** Why: the mode is the provider's own setting, read live; a copy in the file
  would drift from it.
- **Rename keeps the role's id and file name.** Why: a chat and the card's `role:` refer to the id, so renaming must not
  orphan them.
- **A role's name must be unique among every listed role, provider roles included.** Why: the picker shows names, and
  two with one name cannot be told apart.
- **Claude's six modes pass through by name: `default`, `acceptEdits`, `plan`, `auto`, `dontAsk` and
  `bypassPermissions`.** `dontAsk` is a normal Claude mode, shown as "dontAsk · from Claude settings", with no warning
  mark. Only `bypassPermissions` is full access, and it also sets the SDK's second opt-in. A value that is none of them
  starts the role on Ask with a problem and a note naming the file; the search stops there (changed in the review
  fixes below). Why: the user decided each provider's own mode names are used
  (2026-11-09); the Dev Lead decided `dontAsk` is supported, not ignored.
- **No setting means Ask, and the role carries no mode.** Why: an absent mode reads as Ask, and STORY-5's built-in role
  list stays exactly the five roles it asserted.
- **Codex: a project's `config.toml` counts only for a project the user's `config.toml` trusts, and wins per key. A
  trusted project with neither key set starts as Codex's own trusted default (`on-request`, `workspace-write`); with
  nothing set and no trust there is no mode, so Ask.** The trusted default is an assumption, logged in
  open-questions.md.
- **A model Claude doesn't have falls back to `default`, with a one-line note on the role and on the chat.** An agent's
  missing model or `inherit` is `default` without a note. Why: AC5; silent substitution would hide it.
- **An agent with no effort runs on `medium`.** Why: the SDK needs one, and it is the built-in default.
- **The composer's mode is a read-only label until STORY-22 adds the picker.** Why: STORY-22 is not part of this story.
- **The note is not kept across a restart.** Why: it comes from reading the role at start, and a restored chat reads the
  role again.
- **A project's roles are read for the chat's own folder.** Why: the same folder the chat runs in.
- **The server's default file access reads no home folder; only `main.ts` wires the real one.** Why: tests must never
  read the developer's `~/.claude` or `~/.codex`. Credential files are never read.
- **A save writes only the fields the user changed** (reverses the earlier "A prompt-only save writes the fitted
  model"; see the review fixes below).
- Files and seams: `role-registry.ts` (list, read, edit, watched), `claude-reader.ts` and `codex-reader.ts` (one reader
  per provider behind `provider-reader.ts`), `role-actions.ts` (the only writer, `.featra/roles/` only),
  `role-watch.ts` (live list, folders made after the watch began included). No new ADR: ADR 0018 gets a short note.

### STORY-20 and STORY-5 checks changed (decided by the Dev Lead)

Reason for all of them: AC1 adds Settings › Project › Roles.

- `packages/client/test/settings-pages.test.ts` (page list): "project:Roles" is appended after "project:Workflow".
- `packages/client/test/components/settings/SettingsView.test.tsx`: the Project nav buttons were `[WORK]`, now
  `[WORK, "Roles"]`; the page count was 5, now 6. The keyboard test's "project page" index is now the second to last
  button, since Roles follows it, and Roles is waited for like Workflow. Nothing was removed or relaxed.
  Two more indexes in the same keyboard walk follow from the same page (approved by the Dev Lead after the fact,
  2026-11-09): `projectLoaded()` is awaited for the last two pages (`i >= buttons.length - 2`, was the last one),
  and "Overridden" shows on the second to last page (`i === buttons.length - 2`), Workflow, not the last.
- `packages/server/test/ws-chat.test.ts` and the other STORY-5 checks are unchanged.

## 2026-11-09 — STORY-6 review fixes

- **Claude's managed settings are the highest layer** (Windows `C:\Program Files\ClaudeCode\managed-settings.json`,
  macOS `/Library/Application Support/ClaudeCode/managed-settings.json`, Linux `/etc/claude-code/managed-settings.json`),
  then local, project and user. Why: Claude applies them over every other file, so Featra must show the mode Claude
  will run. The tests never read the machine's: `RoleFs` carries the path and each test gives its own.
- **`disableBypassPermissionsMode: "disable"` in any layer (under `permissions` or at the top level) turns every
  bypass into Ask with a note**, the settings' own and an agent's. Why: Claude refuses bypass then, so showing full
  access would be wrong and unsafe.
- **A Claude agent's `permissionMode` beats the settings files for that role**, shown as "from the agent", with the
  same full-access warning. An unknown value starts the role on Ask with a problem and a note naming the file.
  Codex-origin roles stay on Claude's settings (M1). A Codex agent's `sandbox_mode` is not read (open-questions.md).
- **An unknown `defaultMode` in a higher layer no longer falls through to a lower layer** (changes the earlier
  decision that skipped it and read the next file). The role starts on Ask with a problem note naming the file. Why:
  safety: a typo must not unlock a lower layer's bypass. A file that isn't valid JSON is still skipped with a problem.
  The two tests that asserted the fall-through (`role-modes.test.ts`, work-format and server) are split: the
  malformed-file skip is unchanged and the unknown mode now asserts the stop. Both were written in this story.
- **Codex trust matches the chat folder, every folder above it (the git root among them) and, in a git worktree, the
  main checkout.** `\\?\UNC\srv\share` reads as `\\srv\share`, and UNC paths compare ignoring case. Why: Codex writes
  the entry for the repo root, and a worktree lives elsewhere.
- **New, duplicate and customized roles never overwrite a file.** The id is chosen against every file name in
  `.featra/roles/`, parsed or not, ignoring case, and the target is checked again before the write. Why: a file that
  failed to parse, or `Tester.md` beside `tester.md`, was silently replaced.
- **A save writes only the fields the user changed.** A built-in's file holds just those, so the rest keeps following
  Featra's updates; a custom role's file holds all. A blank body means no prompt, so a model-only override keeps the
  built-in's prompt. The page's prompt-save test asserted the full form and now asserts the prompt alone (written in
  this story).
- **Role watchers end when their project is closed**, not only when the socket does. Why: the project's chats were
  already closed there, and the watchers kept folders open.

## 2026-11-09 — STORY-47: Featra MCP logs decisions and open questions

- **The MCP reaches the server over a second, narrow socket (`/v1/agent`) with a secret per chat; the server takes the
  chat from the secret.** Why: the window's token opens every method, `chat.approve` among them, so handing it to an
  agent's process would let the agent approve its own tools. An agent can log into its own chat and do nothing else
  (ADR 0019).
- **`McpServerSpec` is provider-neutral, in the session options; the Claude adapter maps it to `mcpServers` plus an
  `allowedTools` rule for `mcp__featra`.** Why: a Codex or ACP adapter maps the same spec to its own config, and the
  user is not asked to approve Featra's own tools. This amends ADR 0018's "no allow lists" for that one rule (noted in
  the ADR).
- **Each entry carries a hidden `<!-- featra:ID -->` marker; Undo removes that entry's lines only.** Why: Undo must
  take back exactly what was logged, even with later entries logged or the user's own text added. If the user edited
  the entry's lines Undo refuses ("That entry was edited. Remove it from the file yourself.") so their words are never
  thrown away; if the entry is already gone it succeeds quietly, since the file is already as Undo would leave it.
- **The server is the only writer: a per-file queue, atomic temp-file and rename writes, and a missing file is created
  from the scaffold header.** Why: two agents logging at once must both land, a crash must not leave half an entry,
  and `decisions.md` may not exist yet in a project that skipped init.
- **Entries are written in the chat's working folder** (`decisions.md` and `open-questions.md` at its root). Why: the
  card's note, so they are committed with that branch's work.
- **The setting is read by the server when an agent starts and again at every log: the project's
  `.featra/config.yaml` `mcp`, else the app default in `settings.json` (read only), else on.** Why: Settings › Project
  already has the toggle and its override logic, and the server never writes the user's settings. Turning it off must
  reach chats that are already running, so a chat that is no longer offered the MCP loses its secret and a log from
  one that is off is refused with "Featra MCP is off for this project."; the Settings help says so.
- **The tool descriptions are the only instruction agents get.** Why: Featra injects no system prompt (ADR 0006), so
  each description names what to log (a choice that changes behavior or scope, a public contract, stored data or
  security, or one that picks between real trade-offs) and what not to (trivia). A tool takes more tools later:
  `draft_cards` (FEAT-4) is one more entry in the registry.
- **A bad tool input is a tool error that says what to fix; nothing is written.** Why: agents' input is data from
  outside, and the agent can correct and call again.
- **The `card` input is optional and checked as a card id.** Why: no chat knows its card yet (open-questions.md), so
  the agent says it when it knows it.
- **`logged` and `log-undone` chat events are live only: the transcript restored after a restart does not show them,
  and Undo works while the server runs.** Why: the ledger of entries is in memory and the saved transcript is the
  agent's own. The entry stays in the file for the user to edit.
- **The Featra MCP toggle joins the Agents group in Settings.** It uses the existing work-setting machinery (app
  default and project override).
- **Changed assertion: `apps/desktop/test/settings-store.test.ts` > "an override is written to config.yaml, keeping the
  file's other keys and comments" now expects `{ mcp: true, progress: "tasks" }`, where it expected
  `{ progress: "tasks" }`.** Why: the fixture's config had `mcp: true # tools for agents`, written when `mcp` was a key
  Featra didn't expose. `mcp` is now a project setting (the toggle above), so a project that sets it has an override,
  and showing it is the behavior the story adds. The fixture is as it was; only the expected overrides changed. The
  Dev Lead approved this change.
- **`knowledge: read-only` turns logging off; under `edit` and `propose` logging goes straight in.** Why: `read-only`
  is the user saying agents must not change the project's knowledge files, and `decisions.md` and `open-questions.md`
  are two of them, so under it the MCP offers no tools and a call that gets through is refused ("Logging is off: this
  project's knowledge setting is read-only."). Under `propose` the chat's Undo is the review: the entry is shown at
  once with Undo, which is a lighter check than approving first, and a decision logged only after approval would
  mostly not be logged. Whether `propose` should ask first is in open-questions.md. It replaces the earlier choice that
  logging ignores `knowledge`. The setting is the project's (and app default's) `knowledge`, as it has no per-role form.
- **A marker-looking comment in an agent's text is removed again until none is left.** Why: removing one can join the
  text around it into another, and a forged `<!-- featra:ID -->` would let one entry's Undo find another's lines.
- **A file keeps its own line endings: an entry is added in the ending of the file's last line break, and Undo removes
  lines without rewriting any other line's ending.** Why: a CRLF or mixed file would otherwise show a whole-file diff
  after one log or one Undo.
- **A write never replaces a file the user changed since it was read: the file is read again just before the rename,
  and the write starts over (up to five times) when it differs.** Why: the user may save `decisions.md` while an agent
  logs, and an atomic replace would silently drop their save. A small window between that read and the rename remains,
  which only a lock could close. The temporary file has a name of its own, and a rename that fails with EPERM or EBUSY
  (a scanner or editor holding the file on Windows) is tried again a few times before a clear error.
- **Undo also takes back the blank line `addEntry` put before the entry, when nothing follows the entry; a line added
  under the entry at any depth counts as an edit and refuses; ids are 8 random bytes and the ledger is keyed by chat
  and id.** Why: Undo should leave the file as it found it, never discard what the user wrote under an entry, and one
  chat must not be able to take back (or collide with) another's entries.
- **The server checks `dist/mcp.cjs` exists before it offers the MCP, and logs one clear error when it doesn't.** Why:
  an agent given a stdio server that can't start sees a broken tool, not a missing build. A test builds the bundle and
  runs it over stdio, so a bundle that doesn't run fails the unit tests.
- **An agent's secret is compared with the same constant-time `sameSecret` as the window's token.** Why: a guess must
  not learn anything from how long the lookup took.

## 2026-11-09 — STORY-7: question inbox and notifications

- **The Inbox is a second view of the chat's own requests, never a second way of deciding.** Its items render the chat's
  `ApprovalPrompt` and `QuestionForm` and answer through `chat.approve` and `chat.answer`; the server's Inbox only
  watches what the chat manager already holds. Why: one path means one answer is taken once, and an answer in either
  place clears the item in both because the clearing comes from the chat's own event, not from the Inbox.
- **The server holds each request with its asked time on the server's clock, and a request is due when `now - at` is at
  least the wait.** Why: the page's clock can drift or sleep with the window; the server's is the one that was running
  while the user was away. Tests move a manual clock and timers by hand and never sleep.
- **The wait is sent by the page in each `inbox.watch`, not stored by the server.** Why: Settings stays the one place
  the wait lives; a changed setting makes the page watch again, so each watcher has its own wait and nothing on the
  server needs to learn about settings.
- **The wait is 10 minutes by default and may be set from 1 second to 24 hours, fractions allowed; Settings offers
  presets (1, 2, 5, 10, 15, 30, 60 minutes) and the current value.** Why: 10 minutes is the card's decision. The
  1-second floor lets an e2e journey seed `settings.json` with 0.05 (3 seconds) and wait for the real clock instead of
  faking it; the day cap keeps a timer within what `setTimeout` can hold.
- **Notifications are decided in the main process, not the page.** The page tells main about each new request over
  `notifications:asked` (from `inbox.asked`, which pushes at once, before the wait); main checks the setting and focus
  and shows it. Why: focus is the window's, which main knows without asking the page; the setting is main's own copy.
  Electron's `Notification` is held in a set so it isn't collected before it is clicked; a click reveals the window and
  asks the page to open the chat.
- **In e2e, `testHooks` records each notification with a way to click it, and holds a focus flag the test can set.**
  Why: the OS notification centre and window focus can't be driven in CI, and the boundary faked is only Electron's
  `Notification` and the focus check, not the notifier's rules.
- **The sidebar count is the number of items in the Inbox, so it is zero while requests are inside the wait.** Why: the
  count must match what the view lists; the chat's own dot already shows an unanswered request at once. The badge's
  number is hidden from assistive tech and a "N waiting" label is read instead, set off by a comma so the name reads
  "Inbox, 1 waiting".
- **The Inbox and notifications are for the project in front.** Why: the server's watches are per project folder, as
  chats are. Notifying for a project that isn't open is in open-questions.md.
- **`ChatSummary` gains an optional `card`, set by an optional `card` in `chat.start`.** Why: AC1 shows the chat's card
  and no chat knows its card yet; STORY-9 is where a chat starts from one, and the field is ready for it.
- **The settings live in Settings › General, as the page that holds the app's other settings.** Why: the card says
  "Settings › App", and the app's settings page in this build is General. The browser tab hides the page, as before.
- **`QuestionForm` is exported from `QuestionCard.tsx`, and the Inbox reuses it.** Why: the form is the card without its
  chat frame; copying it would let the two drift.

### STORY-7 review fixes (PR #14)

- **The Inbox, its count and its notifications cover every open project; this replaces the "project in front" decision
  above.** "Open" means the projects the server holds chats for. `inbox.watch` and `inbox.asked` take an optional
  `dir`; without it they cover all of them, and the API still filters by the projects the client may see. Items carry
  `project` (the chat's folder), the view shows its name, and a click or notification switches to that project first,
  then opens the chat. Why: a request waiting in another project is as unanswered as one in front.
- **At most one OS notification per chat: a new request closes that chat's earlier toast.** Why: the chat has one thing
  to answer at a time, and a stack of stale toasts for one chat is noise. The notifier keeps the handle per chat.
- **The question notification's body is the question's text, cut to 80 characters with an ellipsis.** Why: it says what
  is asked without opening the app.
- **`inbox.opened` for a request already held changes nothing: `at` is kept and `inbox.asked` isn't pushed again.**
  Why: a repeat would restart the wait and re-notify. Regression test added.
- **Timers are per Inbox, and every scheduled one is tracked so `close()` clears all.** Why: module-global state leaked
  between servers and tests.
- **`useInbox` ignores pushes from a watch it has replaced.** Why: a late push from the old watch would overwrite the
  new list.
- **Item 1 of the review (the General page showing only when `closeToTray` is known) is not changed.** Existing
  assertions require the page hidden in that case; changing it means changing them. Left for the Dev Lead.
- **Dev Lead ruling on item 1: no change.** The desktop app always reports `closeToTray` (`closeToTraySupport` returns
  an object on every platform), so General, with Inbox wait and Notifications, is always reachable there. It is hidden
  only in a plain browser tab, which has no desktop notifications. When remote control (M2) brings the client to a
  browser, the Inbox wait must get a page of its own there.

## 2026-11-09 — STORY-22: composer controls and context meter

- **A change restarts the agent on the next send, resuming the same session; a running turn is untouched.** Why: the
  SDK takes model, effort and permission mode when the agent starts, so the supported way to change them is a new agent
  with `resume`. A change that leaves the settings as they were keeps the agent (ADR 0020).
- **Claude's `default` mode is labelled "default (Ask)".** Why: each provider's own names are used (earlier decision),
  and the label ties Claude's name to Featra's Ask.
- **Full access has a ceiling: the mode the chat started in. A chat that didn't start in full access never reaches it,
  by a mode pick, a role change, or a saved file.** Why: a role whose settings start in `bypassPermissions` would have
  carried full access into a chat the user was asked about. A role change into such a role leaves the chat in the
  first mode the adapter lists (Ask for Claude). `disableBypassPermissionsMode` already downgrades such a role's start
  mode, so the composer honours it the same way. Review fix.
- **Changing the role resets model, effort and mode to the new role's, and the user's other choices in the same change
  apply over them; a role of another provider is refused ("That role runs on another agent.").** Why: a role is a
  prompt plus its settings, and a chat has one agent.
- **The server refuses a model, effort or mode the adapter doesn't list ("The agent doesn't offer that.").** Why: the
  adapter's controls are the one source of what is valid.
- **Usage is the last main-thread assistant message's input, cache and output tokens; the window is the result's
  `modelUsage` entry for the session's model, else the only entry, else null.** Why: the last message holds the context
  the next turn starts from; a subagent's or a second model's numbers aren't the chat's. Featra never guesses a window.
- **A `usage` event comes before `turn-end`; a restored chat reads usage from its history, without a window.** Why: the
  meter updates as the turn ends, and history has no `modelUsage`.
- **`chat.controls` and `chat.configure` are their own methods, not part of `chat.watch`.** Why: the watch snapshot is
  the event log (a test asserts it), and settings are not events.
- **The header shows what the chat runs with once a setting has been changed in the composer.** Why: it must agree with
  the controls; until then it shows what it always did.
- **The meter is hidden until the first usage, and has no `role="status"`.** Why: an empty meter says nothing, and the
  composer's full-access warning is the one status there.
- **The composer's settings and last window are saved with the chat in `chats.json`, only when they differ from the
  role's start or a window is known.** Why: a reopened or restarted chat keeps its choices and its meter shows the
  window at once; saving nothing for an untouched chat keeps old entries and tests valid. A saved mode or role that no
  longer fits what the provider offers falls back to the role's start, within the ceiling. Review fix.
- **The chat-list row shows the chat's effective model and effort, not the role's.** Why: it must agree with what the
  chat runs with. Review fix.
- **Changing the model drops the saved window; the meter shows tokens only until the next turn reports the new one.**
  Why: the window was the old model's and Featra never guesses. The meter in an open client may show the old window
  until then. Review fix.
- **Composer changes to one chat run one after another.** Why: a role change waits on a role lookup, and a model or
  effort change made meanwhile must not be overwritten by it. Review fix.
- **The Claude adapter takes its start settings before its first await.** Why: a change made while the agent is
  starting then differs from what it started with, so the next send replaces it, without relying on sends being blocked.
  Review fix.
- **`auto` mode is offered from the composer; the user picks it explicitly, unless Claude's `disableAutoMode` is set.**
  Why: unlike full access it still decides per action and the user chose it. Claude's docs give
  `permissions.disableAutoMode: "disable"` (the settings index lists it top-level; both are read), honoured through the
  same layers as `disableBypassPermissionsMode`: no `auto` in the controls, and a role or default mode of `auto` starts
  on Ask with the note "Claude's settings turn off auto mode: starting on Ask." Review fix.
- **`contextTokens` includes the last turn's output tokens.** Why: the output is part of the next turn's context. Review fix.
- 2026-11-10 — FEAT-3 accepted by the user without a hands-on check of each story (STORY-46, 6, 47, 7, 22, BUG-13);
  a true UAT comes later. The user chose to keep moving rather than start test sessions now. FEAT-3 merges to main.

## 2026-11-09 Subagents nest for every provider

- Subagents a chat starts (Claude's Agent tool, Codex subagents, any provider that reports them) show nested under that
  chat, read-only. New STORY-48 in FEAT-15; STORY-32's import ACs are now provider-neutral too. Why: the user wants one
  model for every provider, not a Claude or Codex special case. FEAT-3 keeps its scope.
- 2026-11-10 — STORY-11: the PR chip's label is the PR number (`#14`), with the full URL on hover, never the raw URL.
  Why: the user's review of FEAT-3 found the Work list's PR column printing raw URLs.

## 2026-11-10 FEAT-4 Shaping split into four stories

- STORY-8 (Dev Lead drafts a feature), STORY-49 (review a draft in its chat), STORY-50 (send a draft back) and
  STORY-51 (approve or reject a draft), built in that order. Why: each is a vertical slice the user can try on its own.
- The button is "Approve" in FEAT-4; FEAT-5 renames it "Approve and start" when approving also starts the work.
- A later `draft_cards` call from the same chat updates that draft in place, keeping its IDs.
- Drafts stay uncommitted on main; Approve commits them locally without pushing; Reject deletes the files.

## 2026-11-10 — STORY-8: Dev Lead drafts a feature

- **`draft_cards` is one tool over one agent-socket method (`cards.draft`); the server writes the cards, to main's
  checkout, uncommitted** (ADR 0021). Why: ADR 0002 has main own a draft and the server allocate IDs, and a draft is
  the user's to review before anything is committed. IDs come from `nextId` over all owner cards, calls are serialized,
  and new files are all written or none.
- **One open draft per chat.** A call without one makes a Draft feature; a call with one revises it in place, with no
  `feature` parameter. Why: the story's rule is "a later call from the same chat updates that draft", and a parameter
  the agent could get wrong buys nothing.
- **A story is kept by its `id`; a story left out is Cancelled, not deleted; a story with no `id` is new.** Why: the
  agent sends the whole draft each time, and history must keep what was dropped. An `id` the draft doesn't have is
  refused, so a typo can't touch another card.
- **The drafting chat is stored on the feature as the frontmatter key `drafted-by`.** Why: STORY-49 opens that chat from
  it, and `card.extra` already round-trips unknown keys. Review is derived (status `draft` plus `drafted-by`) and shown
  on the Work row as a "Review" badge; drafts also count under the Needs review filter.
- **New history field `content`:** `to` names what changed (title, story, criteria, tasks; a feature's description and
  stories), `from` is null, `by` is `session:<chat>`. Why: AC3 wants each card's history to record the change, and
  `status` events can't. A card whose text didn't change gets no event. Ticks and test links on unchanged text are kept.
- **Stories are created at the first not-started stage with role `developer` and no agent; a draft feature has no epic.**
  Why: the most standard defaults; the user sets the rest when reviewing.
- **The MCP off switch and the knowledge setting apply.** Read-only knowledge already withholds the whole MCP (tested
  behaviour), so it withholds `draft_cards` too, and a running chat is refused ("Drafting is off: this project's
  knowledge setting is read-only."). Why: a draft writes cards, which read-only forbids. Both are read at each call and
  the refusal writes nothing.
- **The tool description teaches the card format, and a refused input says what to fix.** Why: Featra injects no
  prompt (ADR 0006); the agent reads the description and the error.
- **Two existing assertions grew by `draft_cards`:** the MCP's tool list in `packages/mcp/test/stdio.test.ts` and
  `apps/desktop/test/mcp-bundle.test.ts`. Why: they assert the full list of tools, and the story adds one. Nothing was
  weakened. `FeatureRow.draftedBy` and `review` are optional, so the normalizer's existing test is unchanged.

## 2026-11-10 — STORY-8 review: rulings 1-9

- **A revision is atomic (ruling 1).** The writer resolves every card's owner root and reads every file it will
  replace before the first write; any failure restores the old files and removes the new ones. A card owned by a branch
  that isn't checked out refuses the call before anything is written. Why: a half-applied revision leaves a draft that
  no call produced.
- **Only stories in the first stage can be left out or changed (rulings 2, 3).** A started story must be sent
  unchanged; leaving it out or changing it refuses the whole call, naming each story and its stage. A started story
  keeps its order, and a change of order alone doesn't touch it. Why: the agent must not cancel or rewrite work that
  has begun.
- **A feature that has left `draft` is not revised (ruling 4).** The call is refused ("FEAT-N is already <status>;
  drafts can't be changed after approval. Ask the user to add scope in Work."); the brief's `update_card` doesn't
  exist, so the message points at Work. No second feature is made silently. This replaces my first-pass behaviour of
  starting a new draft after approval; the test that asserted it was rewritten.
- **The user's edits are not overwritten (ruling 5).** Two signals: a `by: user` history entry after the draft's last
  entry (status, evidence and acceptance moves don't count, they aren't the draft's text), and a fingerprint
  (`drafted-content`, a hash of title, description, criteria and tasks) stored on each card the draft writes. The
  fingerprint is needed because card-pane text edits write no history. A call that only repeats what the user wrote is
  let through and recorded as a `merged` event, so the draft takes the text as its own and isn't blocked for good. The
  error lists each such card with its title, criteria and tasks. Each revision's history entry now records the old
  values in `from`.
- **A change of order is a history entry (ruling 6):** part `order`, with the old order in `from`.
- **One serialised lane for every card write, and exclusive creation (ruling 7).** Drafts and card-pane edits share the
  server's card lane. A new card file is created with an exclusive link, and an ID that exists on disk under any name
  is taken; the call allocates again (up to ten tries). Known limit: a second app instance on the same project is out
  of scope, and nothing here serialises it.
- **"Not drafted." is added in one place (ruling 8):** the MCP server, from the tool's `failed` prefix. The bridge, the
  writer and the tool throw bare messages.
- **The Review badge is named for its feature and uses a token that meets contrast (ruling 9):** `role="img"` and
  `aria-label="FEAT-N draft, needs review"`; `--warn` is at least 4.5:1 on the row surfaces in both themes, asserted
  from the shipped CSS in `apps/desktop/test/badge-contrast.test.ts`.
- **Tests I changed because a ruling changed the behaviour:** the second-feature test (4); `from: null` in three history
  assertions (5); the agent-socket assertions on `extra` (the fingerprint) and on the doubled prefix (8); the old
  "can't be written" test, whose obstruction is now a taken ID that gets a new one, now injects the disk failure.
- **Dev Lead approval of those test changes (2026-11-10):** each one follows a ruling above and asserts the new
  behaviour as strictly or more strictly; none was weakened. Approved.

## 2026-11-10 — STORY-49: review a draft in its chat

- **Pane text edits now write history, for every card (AC4).** `applyCardEdit` appends a `by: user` `content` event
  naming the part and the old value; an edit that changes nothing writes none. This is the STORY-8 review's finding
  (pane text edits wrote no history). ADR 0022.
- **Ruling 5 still holds, with a test that proves it:** a `draft_cards` revision after a pane edit is refused (work-format
  and through the real card actions and draft writer). A `notes` edit does not block the agent, since a draft doesn't
  write notes.
- **Hand-set chat names (ambiguous in the brief, decided):** the chat summary records who set its title
  (`titleBy`: message, draft or user). A draft replaces a message-derived or earlier draft title and never a user's.
  There is no rename-by-hand yet, so no product path sets `user`; the rule and its test are in place for when one does.
- **A draft feature's status list shows only its current status**, so the pane can't approve it (STORY-51).
- **The draft is found from the Work list, not stored on the chat.** One source of truth for what a draft is.
- **Auto-open only for a draft made while the chat is open**, without taking focus from the composer. A draft that
  was already there is offered with Review draft in the header, and Work's Review draft opens the pane focused.
- **Existing test changed (reason: AC4 mandates the new behaviour):** `card-edit.test.ts` "replaces the user story and
  appends no history" now expects the content event, and the description, title and notes assertions expect it too.
  Strictly stronger; no assertion was removed.

## 2026-11-10 — STORY-49 review: rulings 1-6

- **1. A draft's status can't be edited through `card.update`.** `applyCardEdit` refuses any move out of `draft` for a
  feature waiting on review (`needsReview`: draft with `drafted-by`), whatever the target, so every caller is refused,
  not only the pane. STORY-51 adds the dedicated Approve and Reject path. A status edit that changes nothing is still
  accepted. A hand-made `draft` feature without `drafted-by` is not covered (nothing drafted it). Server test through
  the real card actions.
- **2. Notes: a draft revision can't touch them, so the exemption stays.** `planDraft` never writes notes (the card is
  kept with its own notes); tests at work-format and through the real writer prove a revision leaves the user's notes
  exactly as written. A notes edit therefore doesn't count as a user edit of the draft.
- **3. One rule for which draft a chat owns:** `newestDraft` in work-format (highest id number among the chat's
  drafts). `draftedFeature` (the server's revision) and the client's `useChatDraft` both use it; it only counts while
  it waits on review. Tests for two drafts at work-format and in the client.
- **4. Review draft when the chat is gone** (deleted or not in the project's chat list): it opens the draft in Work's
  docked card pane, which now opens a feature's stories with a way back, instead of an error.
- **5. The review request is used up once the pane opens.** The chat tells the app, which clears `reviewChat`; going
  back or forward to the chat shows the Review draft button and doesn't open the pane again.
- **6. The rename after a draft is best effort.** `retitle` is a required dependency of the agent bridge; a failure is
  logged and the draft call still answers, since the cards are already written.
- **Tests I changed:** only fixtures: the agent-bridge fakes in server, mcp and desktop tests gained `retitle: () => {}`
  because the dependency is now required. The "no Approved" client test gained a role-based check on the status list;
  its old assertion stays.

## 2026-11-10 — STORY-50: send a draft back

- **Where it appears.** Send back… is in the draft pane in the chat and on the draft feature in Work's card pane (the
  one `CardPane`), and only while the feature is a draft waiting on review (`CardView.draftChat` is set, which needs
  type feature, status `draft` and `drafted-by`). It is never on a story, a hand-made draft, or a feature that has left
  draft. Note: Work reaches a draft feature's pane only through Review draft when its chat is gone, so there the button
  is always the disabled one; with a live chat Review draft opens the chat.
- **Message.** `Sent back FEAT-N: <reason>` (`sendBackMessage`, work-format), the reason trimmed. It appears in the
  transcript as an ordinary user message because it goes through `chats.send`.
- **Busy chat.** Handled exactly as a normal send: the chat manager refuses ("Wait for the reply, or stop it."), the
  pane shows the refusal, the reason is kept, and no history is written. No queue was invented.
- **Missing chat.** Send back is disabled with "Its chat is gone." (the button's `aria-describedby`); the server also
  refuses and records nothing.
- **Order.** One server method, `draft.sendBack`: validate (non-blank reason, a draft feature, its chat open in this
  project), send, then append the history entry. A failed send writes nothing. The client never writes history. The
  work runs in the shared card lane, so the agent's next revision queues behind the history write.
- **History.** New field `sent-back` (`from: null`, `to: <reason>`, `by: user`). The ruling-5 guard lists it with the
  moves that are not a text edit, so a send-back never blocks the agent's next revision; tests at work-format and
  through the real writer prove it, and that a real pane edit after a send-back still blocks.
- **Provider neutral:** nothing names a provider. Approve and Reject remain STORY-51.
- **Tests changed:** none weakened. The e2e helpers (`project`, `git`, `cardFile`) moved from `draft.spec.ts` and
  `review-draft.spec.ts` into `e2e/draft-project.ts` for reuse; their assertions are untouched. The client fake card
  server gained `sendBack`.

### STORY-50 review rulings

- **A history write that fails after the send.** The server retries the write once. If it still fails, `draft.sendBack`
  succeeds with `{ recorded: false }` instead of an error, and the client closes the form and says "Sent. Couldn't
  record it in history." The message is never sent twice: a retry only repeats the write. Tested with an injected disk
  failure.
- **Reason limit.** 2,000 characters (`SEND_BACK_MAX`, trimmed length on the server). The server refuses more, and the
  textarea stops at the limit and shows a counter from 1,800 characters.
- **Lane scope.** `chats.open` runs before the card lane; the lane covers only the send and the history write.
- **No stale write.** After the send, the owner's copy of the card is read again inside the lane and the entry is
  appended to that, so an edit made outside Featra in between is kept. The trailing rescan is gone.
- **Work's Send back is reachable only when the chat is gone** (its feature rows open a card pane only then). That is
  accepted.
- **Client tests** cover UI behaviour only (the fake card server answers what a test sets); ordering and validation are
  proved by the server tests. The earlier client assertions on the chat message and the history entry moved there.
- **Dev Lead approval (2026-11-10):** the client assertions on the sent message, transcript and history entry were
  removed because ruling 5 made the client fake thin; the same facts are proven against real code in
  `draft-send-back.test.ts` and `draft-send-back-chat.test.ts`. Approved.

## 2026-11-10 — STORY-51: approve or reject a draft (ADR 0023)

- **Buttons.** Approve and Reject sit next to Send back, in the chat's draft pane and Work's card pane, on a draft
  feature only (`CardView.draftChat`). Text is exactly "Approve" (FEAT-5 renames it). Approve asks nothing; Reject asks
  "Delete FEAT-N and its N stories?" (Delete / Cancel, focus on Cancel, Escape closes only the question).
- **Lane.** `draft.approve` and `draft.reject` run in the card lane and re-check draft state there. The STORY-49 guard
  on `card.update` still refuses a status move out of draft.
- **Baseline.** There was no stored form, so `extra.baseline = { at, stories }` on the feature, built by the pure
  `planApproval`; `scopeBaseline` returns the stored `at` when present and otherwise the old computed value.
- **History and stories.** Approval appends a `by: user` status event; stories stay New. Cancelled draft stories are
  deleted, not committed (one git already tracks is kept and left out of the commit).
- **Commit.** Pathspec-limited in main's checkout, message `FEAT-N: approved <title>`, hooks run, never pushed. Refused
  up front when main isn't on the base branch or is mid merge/rebase/cherry-pick/revert/bisect. A failed commit restores
  every card file byte for byte and shows the git error.
- **Reject.** Refused if any file is tracked or staged; deletes the files; git stays clean. The chat keeps its title and
  hears nothing. A later `draft_cards` from that chat gets the existing refusal (tested).
- **Tests.** No existing assertion changed. The client card-server fake gained `review`; the e2e helper `project()`
  sets a repo-local git identity so the app's server can commit.

### STORY-51 review rulings (2026-11-10, PR #23)

- **Draft scope.** The draft is the feature and every story under it that is untracked and owned by main, including a
  story the user added during review. The Reject count and the Approve commit use that same set. A child in a worktree
  or on a feature branch, or a tracked live child, refuses both actions and names the story. Tested with a user-added
  story and a worktree-owned story.
- **Git environment.** The global strip of `GIT_CONFIG_PARAMETERS` and `GIT_CONFIG_COUNT` in `gitEnv` is reverted; a
  test proves product git still passes `GIT_CONFIG_COUNT` through. The hook-failure tests remove those variables from
  `process.env` themselves (and restore them), because the pre-commit hook runs the tests under
  `core.hooksPath=.githooks`.
- **Default branch.** `baseBranch` from the config if set, then `origin/HEAD`, then main or master, whichever exists.
  Detached HEAD, a repo with no commits and a missing branch each get a clear message. The scan itself resolves the
  branch, since the main root exists only when the base branch is checked out. Tested with master, origin/HEAD, config
  winning, detached HEAD and an empty repo.
- **Rollback.** The index entries of the draft's paths are recorded before `git add` and restored with the checked
  runner after a failure; if restoring fails the message says so. Tested with a path the user had staged and with a
  failing reset (a hook that breaks the branch).
- **Cancelled stories.** One git already tracks goes into the commit as Cancelled; an untracked one is deleted.
- **Baseline.** For a feature with a stored baseline, added scope is the stories not in `baseline.stories`. Tested for a
  story added after approval, one created in the same second, and an old feature with no stored baseline (same result as
  before).
- **Stale write.** Approve parses each card from the bytes it reads in the lane and checks them unchanged right before
  writing; the scan's copy is not used. Tested with an edit after the scan (kept) and during the approve (refused).
- **Reject question.** It is an `alertdialog` labelled "Reject" and described by its question. Escape closes it from
  anywhere, focus stays inside (Tab wraps, outside focus returns to Cancel), and after cancelling or a refusal focus goes
  back to Reject. Delete is `aria-disabled` while busy so it keeps focus. Client tests changed the role query from
  `group` to `alertdialog`; no assertion was weakened.
- **E2E Enter vs click.** Root cause is e2e timing, not product. The chat's draft pane opens with
  `focusOnOpen={shown.focus}` and does not take the composer's focus. The CI trace of the failing run shows the second
  chat's `fill` taking 6 ms (8777.265 to 8783.806) against 72 ms in the first chat (8179 to 8251): the text went into
  the previous chat's composer, which is still on screen and editable until the new chat replaces it. The helper now
  waits for the open chat's `data-chat` to change before filling, and keeps the Send click.
- **Tests.** `draft-review.test.ts` was split into `draft-review-fixture.ts` plus approve, reject, rollback, scope and
  branches files. The rebase test now expects the rebase refusal exactly (the mid-operation check runs first); it
  accepted either message before. Added: paths with a space, master, detached HEAD, a failing reset, a story not in the
  draft.

### STORY-51 e2e timeout on Windows, run 42783817510 attempt 1 (2026-11-10)

- **Evidence.** The trace (artifact `e2e-windows-traces`) shows the first test of the run: launch 1.3 s, New chat and
  Dev Lead, fill 13 ms, Send, the message in the log, then `expect(FEAT-2 pane).toBeVisible()` failing at its 5 s
  default. Nothing is recorded after that until After Hooks at 60 s. So the 60 s "timeout" was the cleanup, not the test:
  the spec closed the app only on success, and the repo's `rm` on Windows waited on files the still-running app held.
- **Cause, as far as it can be proved.** The helper's own wait ran fine (no swap wait on the first chat; the fill went
  to a fresh composer). The draft pane did not appear within 5 s on the cold first test. The trace has no app logs, so
  whether the delay was the MCP process starting or something else is not proved. The rerun passed, and Gate and the
  Ubuntu run were green. The new git calls (default branch) run once per scan on a repo without `baseBranch`, which is
  tens of milliseconds, not seconds.
- **Fix.** The spec now closes the app in `finally`, so a failing step reports itself within its own timeout, and waits
  for the tool's answer ("Tool said: Drafted FEAT-N") in the log before looking for the pane, so a slow agent turn and a
  missing pane fail at different steps. No timeout was lengthened. If it recurs, the failing step will now be named.

### BUG-12: work-watch and card-watch tests flake in full runs (2026-11-10)

- **Reproduced.** Three full `pnpm test:unit` runs on the unchanged branch all failed (about 132 s each). The failing
  tests were the ones on the card: `ws-work` work.watch AC5, AC6 and card.watch, `card-actions-draft` "appends one entry
  per edit", and `work-watch` "asks git again when a branch changes" or "a worktree goes". With 12 busy threads running beside
  vitest on the three server files that hold them (`ws-work`, `work-watch`, `card-actions-draft`), 0 of 5 runs on the
  old code passed.
- **Cause: the PC, not a lost event.** The PC runs out of memory during a full run. Sampled every 2 s: available memory
  fell from 1.3 to 2.6 GB to 200 to 500 MB and paging reached 30,000 to 95,000 pages/s. 15 GB total; before the run
  `vmmemWSL` held 7.3 GB, Windows' paged and non-paged pools 7 and 4.5 GB (abnormal, with about 260,000 handles) and
  MsMpEng 1.5 GB, with 49 GB of 61 GB committed. Windows then starts git slowly: the median start went from 47 ms idle
  to 240 ms, and the slowest from 1 s to 9 to 15 s. Now and then process creation stalls for
  20 to 40 s everywhere at once (one probe's `git --version` took 29 s while its own event loop ran). Defender's
  MsMpEng was at 100 to 270% of a core during runs. Each stall fails one test per file, the one whose wait it falls in
  (the last full gate showed nine files each losing one test, 30 to 36 s long). In the traces events do arrive; the
  rescan is what waits for git.
- **AC5, AC6 and card.watch are one failure.** AC5's first `work.watch` answer is a full scan (five serial git rounds)
  with a 2 s default wait. When it times out, AC5 never edits, so AC6's `git commit` finds nothing to commit and
  card.watch finds STORY-1 on main. The 1 s assertion on the push after an edit is unchanged.
- **One product bug found and fixed.** An edit made after a watch's first scan read the files and before the watchers
  started was heard by nobody. After a scan that starts a watcher, the watch now scans once more, disk only
  (`work-watch.ts`, ADR 0016 amended). `work-watch-late.test.ts` writes in exactly that gap and fails before the fix.
- **Tests changed, no assertion touched.** `FIRST_ANSWER_MS` (20 s) replaces the 2 s and 10 s waits for an answer that
  needs a full scan: STORY-3 times only the push after an edit. The branch-change wait goes from 5 s to
  `GIT_ASKED_MS` (20 s). `card-actions-draft` now gives its actions the same watch the server gives them, so scans
  reuse git; that test went from 2.9 s to 0.8 s alone. The fixture turns off `maintenance.auto` so a commit doesn't start
  a second git process (276 ms to 204 ms).
- **Not fixed: the stalls themselves.** A worker cap did not cure them (8 workers: 7 tests failed in one gate; 4
  workers: 9 failed in one gate), so no cap is committed. Under the CPU-load soak the fixed code passed 35 of 50 runs;
  every failing run took 53 to 76 s against a normal 27 s, and every failure was one of three waits (`card-actions-draft`
  beforeEach or "refuses a move out of draft", `work-watch` "a worktree goes", `ws-work` draft door check) that a stall
  of 20 s or more outlasts. No wait can absorb a stall longer than the 30 s test timeout.
- **Ruling (the user, 2026-11-10): cap the workers in the pre-commit gate.** `.githooks/pre-commit` sets
  `VITEST_MAX_WORKERS=${VITEST_MAX_WORKERS:-3}`, so the gate runs the unit tests with 3 workers and a value in the
  environment still wins. CI keeps vitest's default (it has not shown the stalls). `pre-commit-hook.test.ts` proves the
  default and the override, and fails without the line. Before: full gates at default workers passed 1 of 11 on this PC
  (150 to 185 s each); commits with 3 workers passed 2 of 2 (about 220 s). Still worth doing on the
  PC (the repo cannot): stop or cap WSL (`wsl --shutdown`, or `memory=` in `.wslconfig`) and reboot to clear the
  kernel pools. A failure with "Test timed out in 30000ms" in several files at once is this, not a regression.
- **Capped results (2026-11-10):** 5 capped gate runs passed 4 of 5 (261, 233, 231, 257 s; one failed at 271 s on a
  multi-file stall: a hook timeout, work-watch "worktree goes", ws-work AC5, AC6 and card.watch together). The capped
  soak was stopped after 8 runs, 6 passing; the failures were stalls of 20 s or more (run 6: door, worktree-goes,
  card-actions timeouts; run 8: card.watch "No matching frame in 2000 ms" in a 59.5 s run). Capping helps but does not
  cure memory exhaustion, so AC2 is not ticked.

## 2026-11-10 — FEAT-4 accepted

- The user accepted STORY-8, STORY-49, STORY-50, STORY-51 and FEAT-4 ("Accept and merge") without a hands-on check;
  a true UAT comes later. FEAT-4 merges to main.

## 2026-11-10 — BUG-12 AC2 relaxed

- The user ruled "Relax AC2, merge": AC2 becomes green CI plus a passing capped pre-commit gate (3 workers), instead
  of 50 full runs in a row. Under the cap the gate passed 4 of 5 and the soak 6 of 8; the failures are 20 s+ process
  stalls from the PC's memory pressure (WSL and kernel pools), which no repo change can fix. The product race fix and
  the cap merge now. No assertion changed.

## 2026-11-10 — FEAT-5 Delegation shaped

- **Start is its own action.** Approve still only commits the draft (ADR 0023). Start, by the user or the Dev Lead
  (`start_feature`), creates `feature/N-slug` and moves the cards' ownership there.
- **Story agents are Featra-run provider sessions that behave like subagents.** Neither Claude's SDK nor Codex documents
  a per-subagent working directory, or stopping and messaging one child reliably. Both document starting a session in a
  folder, streaming it, interrupting it and messaging it. So the Dev Lead (or the story row's Start) spawns a real
  session per story through the provider interface. It nests under the feature's chat; the user watches it live,
  read-only, and can Stop and Resume it. Messages go through the Dev Lead (`message_session`); story agents' questions go
  to the Dev Lead first, which escalates to the user. Native subagents that a session spawns for itself show nested,
  read-only, with Stop where the provider supports it.
- **Story sessions inherit the Dev Lead's permission mode and always-allow rules.** Approvals they still need show in the
  Dev Lead's chat, labelled with the story, then in the Inbox, so the user never has to open a story session to approve.
- **Worktrees go where the provider keeps them** (Claude: `<repo>/.claude/worktrees/`, Codex: `~/.codex/worktrees/`), so
  the user can resume the session in the provider's own tools. Featra never moves or deletes a worktree it didn't create.
- **At most 3 story sessions run at once** (project setting); the rest queue. Stop keeps the stage and marks Stopped.
- **`update_card` is scoped:** a story session edits only its own card (stage up to Acceptance, tasks, ACs, notes,
  evidence), all Reported; the Dev Lead edits cards in its feature. Evidence is committed in
  `.featra/evidence/FEAT-N/STORY-M/`, kept as small as the story allows.
- **Claude runner only in F4.** The spawn interface is provider-neutral; the Codex runner stays on the roadmap.
- Stories: STORY-52 Start a feature, STORY-9 Spawn a story agent, STORY-53 Watch, stop and resume, STORY-10 Agents update
  their own card, STORY-54 Story agents report to the Dev Lead, STORY-55 Native subagents appear nested.

## 2026-11-10 — Start's commit runs no hooks (user)

- The user ruled: Start's commit is card-only and runs no hooks. Featra's own card-only bookkeeping commits on a branch
  with no checkout (Start's, built with git plumbing and published with a create-only `update-ref`) don't run the
  repository's hooks. Every commit made in a checkout still does: Approve in main, and every commit of an agent or the
  user. Reason: Featra's own pre-commit runs the full check, which a temporary worktree can't pass; the plumbing commit
  needs no worktree at all (ADR 0024).

## 2026-11-11 — STORY-9 review rulings (dev-lead)

- **Card fields corrected:** a started story's card records `agent: <provider>` and `role: <role id>` (the first build
  wrote the role into `agent`). Start and `spawn_session` use the card's own role, else developer. The assertions that
  encoded the old value were corrected to match (`story-spawn.test.ts`, `start-story.spec.ts`, `card-server.ts`,
  `start-story.test.tsx`); approved as a spec correction, no proof weakened.
- **The cap counts every turn:** at most N story sessions run at once, including later turns; a later turn waits Queued.
- **Story sessions can't start story sessions;** only the Dev Lead and the user spawn.
- **Queued sessions are kept in memory only** for now; saving the queue across a restart is on the roadmap.

## 2026-11-11 - STORY-10 build choices (story agent, for the Dev Lead to confirm)

- **`update_card` is new, and only ever Reported** (ADR 0027). One `report` history event per call, a `status` event for a
  stage move; both `by: session:<chat>`.
- **`evidenceState.reported` no longer counts a card's creation** (an agent-drafted story is not Reported); it counts a
  session's status move after creation, or a `report`. Regression tests added.
- **The Dev Lead may update stories and bugs of a feature it drafted, but not while the feature is still a review-pending
  draft.** The stage ceiling is the last stage before Done.
- **Evidence:** a plain file of at most 1 MB under the story's evidence folder, one link per criterion, newest wins.
  The card pane does not show the link yet.

## 2026-11-11 — STORY-10 review rulings (dev-lead)

- The story agent's build choices above are confirmed.
- **Spec correction:** the Dev Lead that spawned a story may update that story's card, in addition to cards in features it
  drafted.
- `report` history events store only what changed, as JSON, not the whole card.
- `update_card` is refused once the story's worktree is gone, and only the story's latest session may update it.
- Done and Cancelled cards are refused.

## 2026-11-11 — STORY-53 Stop and Resume rulings (user)

- **Story sessions are watch-only:** the live transcript, read-only, no composer; the Dev Lead steers them (STORY-54).
  The assertion in `start-story.test.tsx` that a story session shows the composer is changed to the opposite, as the
  spec requires.
- **Stop keeps the card's stage** and marks it Stopped with a history event; the worktree and changes are untouched.
  Resume goes on in the same provider session and clears Stopped with a history event. Stopped is derived from the
  history, not a card field (ADR 0026).
- **A stopped session doesn't count toward the cap;** Resume takes a slot or waits Queued like any turn. A queued
  later turn can be stopped.
- **No confirmation, any client:** Stop and Resume are the user's own action and work remotely.

## 2026-11-11 — STORY-54 rulings (dev-lead)

- **The Dev Lead for a story is the chat that spawned it** (the scope STORY-10 uses). If that chat is gone, it is not told.
- **`message_session` to a Stopped story is refused:** "STORY-N is stopped. Only the user can resume it." Proved by a test.
- **Notices are short app-written text** (story id, outcome ended/stopped/failed/asks, one-line summary) with no token
  cost, delivered as a clearly labelled user-role message from Featra. If the Dev Lead is mid-turn they are queued and sent
  as one message when its turn ends.
- **A story's `ask_user` does not reach the user directly;** the Dev Lead gets a notice. The user's own Stop still
  produces a "stopped" notice.

### Build choices (story agent)

- `ask_user` is the provider's own `AskUserQuestion`: refused with a message that has the session end its turn (not
  interrupted), then an "asks" notice at turn end. The Dev Lead answers with `message_session` or asks the user itself.
- **With no Dev Lead, a story's question still asks the user** (the old path and the Inbox). Completion, stop and failure
  notices are not sent at all then: the Inbox holds only approvals and questions, so the ruling "notices go to the Inbox
  for the user" is only partly met. Flagged for the Dev Lead.
- `message_session` is also refused while the session is working or waiting for a slot, from any chat but the spawner
  (a story session included), and for a card that is gone or no story.
- A story the user takes off the queue before it started gets a "stopped" notice.
- `packages/mcp/test/stdio.test.ts` gained `message_session` in its expected tool list (additive, as STORY-10 did).

### Review rulings (dev-lead, round 2)

- **No live Dev Lead: ended/stopped/failed notices are shown nowhere for now;** a question still goes to the user. This
  relaxes the earlier "notices go to the Inbox" ruling. Roadmap: story notices in the Inbox when no Dev Lead is open.
- **Unbounded lead-to-story ping-pong is accepted for now;** roadmap: a per-story notice budget or back-off.
- A queued story that fails to start (its worktree or launch throws) posts a "failed" notice with the reason.
- A Dev Lead whose own turn the user stopped is not given waiting notices; they are held and delivered when its next turn
  that is not a stop ends.
- "asks" notices carry each question with its option labels, every question the turn asked (none overwritten), and may
  run to 600 characters (other notices stay at 160). The ask-summary format therefore changed in
  `story-notices-ask.test.ts` and `story-notice.test.ts`: the old assertions did not hold the options.
- A chat that ends forgets the questions and notices it held. A held question whose Dev Lead is gone by the end of the
  turn asks the user in the story's chat (the no-Dev-Lead path), and the user's answer is sent to the session.
- Delivery errors drop notices only when they can never succeed (the Dev Lead is closed or can't take a message); a
  transient error keeps them for the next idle. Notices held in memory are lost across an app restart: accepted, on the
  roadmap with "keep queued story sessions across a restart". Found while testing: a failed send also dropped them,
  because they were removed before sending; now removed after.
- `message_session` and Resume cannot both put a message in one turn: each claims the session's next turn first
  (`chat-send.ts`), and the second is refused as busy. Proved with a deterministic race test.
- **`message_session` is not gated by the read-only knowledge setting,** only by the MCP's off switch. The precedent
  (the MCP off switch and the knowledge setting apply, decisions of STORY-8) is a ruling about `draft_cards`, because
  drafting writes cards; it was not a ruling about messaging. A read-only project withholds the whole MCP at attach, so a
  per-call gate added nothing. Flagged for the Dev Lead to confirm.
- Messaging a restored, unopened story session works as ADR 0028 says: proved with a restart test.

### BUG-16: update-card journey flakes on Windows (2026-11-11)

- **A card write retries a rename Windows refuses (EPERM, EBUSY), five tries, as the log writer already did.** Why: the
  failing run's row showed the story's turn ending without the card changing, so the update was lost, not late. The
  rename over the card is the one step that fails on Windows alone, when a scan or a scanner has the card open. One
  helper (`busy-retry.ts`) serves `writeAtomic` and the log writer. Not seen in a trace: the cause is by elimination, so
  a further sighting should open the trace first.

## 2026-11-11 — Featra plugins (user)

- Anyone can build Featra plugins that others install; a plugin can add a full pane, a modal, views and actions with its
  own buttons (ADR 0029, proposed).
- Plugin UI is sandboxed and reaches Featra through a permissioned API the user approves at install.
- An opt-in tier lets a plugin run local programs.
- Featra's components and theme are offered, not forced.
- Plugins can bundle role presets and provider parts.
- Install from git, URLs and marketplace lists, and later a curated registry too.
- Designed now, built after M1. Provider plugins stay as planned.

## 2026-11-11 — BUG-18: card-write and Stop tests that fail under load (developer)

- The ordering test "both land, whatever order they arrive in" is timing: card writes share one lane and every run
  passed its assertions. The test world never watched the project, so each write did two unwatched git scans (about
  0.65 s a write, 6.6 s in all). The world now watches, as the app does: 0.9 s, and no longer needs a longer limit
  (24 of 24 parallel copies failed at 30 s before, passed in under 5 s after).
- The Stop test "does not hold the card lane" no longer waits on real time: it takes the interrupt's bound timer over
  and fires it when it says. No assertion changed.

## 2026-11-11 — BUG-17: Draft chat's Message box missing (developer)

- A one-off on the first e2e test of a cold Windows run (14.1 s against 5–6 s): the New chat picker was still open, so
  the app behind it was inert and had no Message box. The cause is slowness, not a product bug; the trace was lost, so it
  is not proven. `draftInNewChat` now waits for the picker to close, with its own 20 s limit, before the composer check.
  No assertion changed.

## 2026-11-11 — BUG-17 and BUG-18 review rulings (dev-lead)

- BUG-18: the ordering test's cost was re-measured with no other load (0.65 s a write); the root cause is the unwatched
  world, and the world now watches. A load time-out can't be a deterministic test, so the 24-copy repro and the 20 ms
  Stop repro stand in for one.
- Roadmap: reuse git state for lane writes on unwatched folders; the ordering case's dependency on "who is calling".
- Product: the New chat picker shows no busy state while `chat.start` runs and its role button can be double-clicked into
  two chats. Taken as BUG-19 after these two.
- BUG-17 has no regression test: the failure needs a cold runner where `chat.start` takes over 5 s; the helper is test
  code and the product path is unchanged. A shared `startChat(page, role)` e2e helper goes on the roadmap, not done here.

## 2026-11-11 — BUG-19: New chat picker busy state (developer)

- While `chat.start` runs, the picker disables the role buttons and says "Starting…", so a double click makes one chat.
  If the start is refused the roles come back, with the reason.

## 2026-11-11 — STORY-55 build choices (story agent, for the Dev Lead to confirm)

- **A subagent is an in-memory, read-only chat, never saved.** Why: it reuses the chat log, watch and list row, so the
  sidebar, the transcript and `chat.stop` needed no new protocol; saving one would copy what the provider owns. It is
  removed when its session ends or its project closes (ADR 0030).
- **Stop is offered only for a background subagent with a known task.** Why: the SDK's `Query.stopTask(taskId)` ends one
  task, but a foreground subagent holds its tool call open and ends only with the turn, so a Stop there would stop the
  session. The row's `stoppable` flips when `task_updated` moves a subagent to the background, and is false once it ends.
  Evidence for the card: sdk.d.ts `Query.stopTask`, `forwardSubagentText`, `task_started.is_backgrounded` and
  `canUseTool` options' `agentID`.
- **Approvals and questions stay in the session's chat, labelled `Asked by the subagent <label>`.** Why: one place to
  answer, one waiting dot, one Inbox path. The label is on the `approval` and `question` events and rides the Dev Lead's
  copy of a story session's request unchanged.
- **Nesting is flat:** a subagent of a subagent sits at the same level under the session (`spawn_depth` and
  `parent_task_id` are ignored). Why: the sidebar stays one level deeper than a story session, not a tree.
- **Subagents are not restored after a restart.** Roadmap: restore from `listSubagents` and `getSubagentMessages`.
- **A resumed subagent with the same task id is ignored after it ends.** Why: the SDK re-registers resumed subagents in the
  background, and showing a second chat for one task would mislead; rare, so not worth a rule yet. (Corrected below: a
  `task_started` for a known ended task reopens the same chat.)
- **The header's model, effort and mode line is hidden for a subagent.** Why: it runs with its session's settings, which
  the subagent chat cannot change or truthfully report.
- **Risk: message shapes are unverified against a real `claude`.** The adapter follows the SDK's types and is proved with
  the fake `query` and the e2e fake SDK (CI), as every other adapter path is (ADR 0013). A first real run may need a fix.

## 2026-11-11 — STORY-55 review rulings (dev-lead and user)

- **Retention (user).** An ended subagent stays nested, marked ended, until its session ends or the project closes. A
  session keeps at most 20 ended subagents (`MAX_ENDED_SUBAGENTS`), dropping the oldest ended first. Each ended row has
  Archive (`chat.archive`), which removes it. The adapter prunes its task and call maps and translators on the same
  rules, and a late message of an archived or dropped subagent makes no chat.
- **Worktree cleanup (user).** The SDK does not report a subagent's worktree: task messages and the SubagentStart and
  SubagentStop hook inputs carry no worktree path, and only WorktreeCreate and WorktreeRemove hook inputs mention
  worktrees, with no subagent isolation field. So Archive removes only the row, and "clean up subagent worktrees" is on
  the roadmap. Evidence is in the card.
- **Stop on the session also stops its background subagents (user, finding 8).** Through `stopTask`, before the turn is
  interrupted; one that refuses is skipped.
- **Build choice 6 corrected (finding 3, C).** Identity is the task id. A `task_started` for a known ended task reopens the
  same chat, running and stoppable, with its log; no second chat.
- **Subagent ends (finding 2).** The session's turn ending ends every non-background subagent still running, with the
  turn's outcome. `task_updated` with `patch.status` completed, failed or killed ends one (done, failed, stopped). A
  message of a task that `isSubagentTask` rejected makes no chat.
- **Finding 4.** The Inbox shows the subagent label for approvals and questions.
- **Findings 5, 6, 7.** A server test runs the real adapter for AskUserQuestion with an `agentID`. A late `task_started` sets
  background, kind and label and emits `updated`, and the row is then stoppable. A message naming both task and call
  aliases the call to the known subagent.
- **Findings 9, 10.** A quiet agent exit with no open turn ends subagents as stopped, not failed. A Stop that races the
  subagent's end is rethrown as `noSubagentStop`.
- **Findings 11 (D), 13, F.** A story session's subagent question still goes to the Dev Lead, with the label in the notice
  text (`Asked by the subagent <label>: ...`). `chats.controls` is not called for a subagent chat. The copy "Asked by the
  subagent <label>" stays.
- **Finding 12.** `canUseTool` moved to `claude-approvals.ts`, the fake SDK's subagent and question turns to
  `apps/desktop/e2e/fake-agent-turns.mjs`, and the `groupChats` rules to `chat-nest.ts`, so `chat-manager.ts` and
  `chat-list.ts` are back to about 300 lines.
- **E (open).** The real claude message shapes are unverified. The user's UAT will include one real foreground and one real
  background subagent run.

### STORY-55 follow-up build choices (dev-lead confirmed)

- Archive refuses a subagent that is still running; Stop it first.
- A subagent pushed out by the cap of 20 ended stays gone; a late message from it makes no new chat.
- A foreground subagent ends with its session's turn; a background one keeps running until it ends, is stopped, or its
  session is stopped.

## 2026-11-11 — FEAT-6 shaping (user and dev-lead)

- **Not every project has GitHub.** Featra detects per project whether GitHub is usable (a GitHub remote and a
  signed-in `gh`). Without it the project is in local mode: no PRs, the same buttons and evidence states, and merges are
  plain git merges.
- **Where checks run is a project setting: CI or this computer.** Private GitHub repos have limited free Actions minutes
  (2,000 a month on Free), so the default is CI only when the repo is public on GitHub with workflows; otherwise this
  computer. Onboarding (STORY-33) asks, with a plain explanation of CI.
- **Local checks.** Featra proposes a check command from the project's files, or the Dev Lead proposes one; the user
  confirms it. It runs at In Review, when new commits land, and on Re-run.
- **Proven** comes from the project's check location: on this computer Featra runs each criterion's linked test; on CI
  Featra reads the JUnit report named in project settings, and Proven from CI is off until it is set.
- **PRs.** Featra opens PRs through the user's `gh`, never the agent. Two project settings, both on by default: "Open
  story PRs automatically" (at In Review) and "Open feature PRs automatically" (on Accept). Off shows Create PR.
- **CI status** is re-read every N minutes (project setting, default 2, since AI reviewers take about that long) and on
  window focus. No tokens.
- **Merging a story** needs Verified, not Accept; Accept gates Done. The user presses Merge, or approves the Dev Lead's
  `request_merge`. Merge commits only. After the merge the worktree and the local and remote story branches are removed,
  and the chat stays read-only.
- **Abandon** warns about uncommitted or unpushed work, then keeps the card as Cancelled or discards it, and removes the
  worktree and branches.
- **Bugs.** The Dev Lead files with a suspected cause, or the user files from Work; Featra proposes the placement and the
  user confirms it.
- **Main** gets an explicit Merge to main click after the feature's Accept and passing checks. Behind or conflicting with
  main goes to the Dev Lead to merge main in, never rebase.
- **Order:** STORY-23 Accept or send back first (no GitHub needed), then STORY-11, STORY-56, STORY-57, STORY-12,
  STORY-58, STORY-13, STORY-14. FEAT-6 stays one feature of eight stories.

## 2026-11-12 — STORY-23 build choices (story agent, for the Dev Lead to confirm)

- **Stories only; the acceptance stage is found by position, not by name** (Dev Lead ruling): the last stage before the first done one (`stageCeiling`), so a project may rename its stages. Send back returns to the first stage in the `active` category. Bugs show neither button until a ruling widens it. `awaitingAcceptance` is the one rule, computed on the server for the Work row and the card view; the row shows it only where the owner's copy can be edited, as the card pane does.
- **Accept on an unverified story records Accepted and stays in Acceptance.** Why: nothing writes Verified yet. `settleDone` is the pure rule that moves an accepted, Verified story to Done (via `checkTransition`); later Verified writes call it, by `system`.
- **Send back is message first, then recorded, with one retry.** Why: as the FEAT-4 draft Send back; a failed write returns `recorded: false` rather than an error, since the agent already has the reason. Draft and story Send back share `sendThenRecord` (server) and `SEND_BACK_REFUSALS` (work-format).
- **A missing session refuses Send back.** Why: a reason nobody receives would be lost, so there is no silent fallback.
- **Send back clears a Stopped mark.** Why: the user is directing the session again.
- **The reason added as a criterion is collapsed to one line**, unchecked, with a `content` history event. The history keeps the reason as written.
- **No confirmation on Accept or Send back.** Why: both are visible in history; a Send back asks for a reason already.
- **Send back's form opens below the Work row**, across its width, not in the name cell.
- **Button labels include the story id** ("Accept STORY-5") so each is unique in the Work list.

## 2026-11-12 — STORY-23 review rulings (dev-lead)

- Build choices confirmed, except matching the acceptance stage by name: it is matched by position (`stageCeiling`), and
  Send back returns to the first `active` stage, so renamed stages keep working.
- Story and draft Send back share `sendThenRecord` and one set of refusal messages; the Work row respects read-only like
  the card pane; the Send back form opens below the Work row.

## 2026-11-12 — STORY-56 build choices (story agent, for the Dev Lead to confirm)

- **A linked test command template, proposed with the check command** (your design note): `linkedTestCommand`, run once per test file. `{file}`, `{name}`, `{namePattern}` and `{report}` are each one quoted argument; `{namePattern}` is the file's linked names, escaped and joined by `|`. Same Checks section, same confirm.
- **Proof is a JUnit report, not an exit code** (review ruling, ADR 0004). `{report}` is a temp path; a criterion is Proven only if the report has a passed test whose full name equals the linked name. A name matching nothing, a name that is only part of another test's name, a skipped test and a run without a report prove nothing. A template without `{report}` says "Can't prove linked tests without a report". The parser is in work-format for STORY-57. The vitest proposal is `pnpm exec vitest run {file} -t {namePattern} --reporter=junit --outputFile={report}`; jest is not proposed because it can't write a report to a chosen path.
- **No command runs this test:** a ref under an `e2e`, `playwright` or `cypress` folder gets that note and its criterion stays unchanged, never failed. An e2e template is a roadmap item.
- **A command changed through git does not run unconfirmed.** The app data folder keeps the last confirmed `checkCommand` and `linkedTestCommand` (`check-confirmed.json`); a different value in `config.yaml` shows "Changed in the project's config" with Confirm. Saving in Project settings confirms. A story can still make itself Verified by editing its own test script (same as CI); ADR 0031 says so.
- **Proposals are kept in the app's data folder, not in the project.** Why: a proposal is not a decision, and the committed config must hold only what the user confirmed. "Use this" fills the field; only Save writes `.featra/config.yaml`. A saved field drops its proposals.
- **Checks apply to a story in the review stage or in Acceptance, not In Progress** (found by position, like acceptance). Why: a half-built story would fail on every commit.
- **Triggers:** the move into review, a change of the worktree's HEAD, and Re-run. At startup the current HEAD is recorded and nothing runs. Evidence is written only on a change, so history does not grow with every run.
- **Queue, not cancel** (my call). A request during a run sets one pending flag; the stale result is discarded and the run starts again. At most 2 runs go at once across the app. Why: a cancelled run may have been the commit's only result, and a result for old code would mislead.
- **Linked tests run after the check command, whatever it said.** An AC is Proven only if every ref is in the report as passed; a missing file counts as a failure; an AC with a ref nothing can run is left unchanged. A run that throws ends with running off and a note; a story's checks are dropped when it leaves review. With no template set the card says so and the criteria stay as they are.
- **Quoting is per platform.** POSIX single quotes. Windows double quotes, refusing `"`, `%`, `^`, `!` and line breaks rather than guessing at cmd.exe. The confirmed check command is run as typed.
- **Where checks run** defaults from `github-detect.ts` (remote, workflows, `gh repo view --json visibility`, fixed argv). Unknown (no `gh`, signed out, failing) counts as not public and says "Couldn't tell if it's public on GitHub, so checks run on this computer."
- **The server watches every allowed project's worktrees** for HEAD changes, permanently: a few more file watchers.
- **`writeProjectValue` in the desktop settings store now delegates to the server's `config-writer`**, so the Checks section and the Workflow page share one writer.
- **A failing linked test shows as "Test failed" on its criterion**, a new proof state beside passed, linked and none.

## 2026-11-12 — STORY-56 review rulings (dev-lead)

- Proven never comes from an exit code: linked tests write a JUnit report through `{report}`, and a criterion is Proven
  only when the report has a passed test whose full name equals the linked name. The JUnit parser lives in work-format for
  STORY-57 to reuse.
- Refs no template covers (end-to-end folders) get "No command runs this test" and are never counted as failed.
- A check command changed through git does not run until the user confirms it.
- Other build choices confirmed, with the unknown-visibility copy "Couldn't tell if it's public on GitHub, so checks run
  on this computer."

## 2026-11-12 — STORY-11 build choices (story agent, for the Dev Lead to confirm)

- **GitHub usable** means a GitHub remote, a `gh` that runs (`gh --version`), and `gh auth status --hostname github.com`
  exiting 0. Only its exit code is read; nothing it prints is kept. The answer is cached for 60 seconds per project.
  Local mode says the first thing missing in one line in Project settings' new Pull requests section.
- **The two settings live in `.featra/config.yaml`**: `openStoryPrs` (default true) and `prRefreshMinutes` (whole
  minutes, 1 to 60, default 2). They go through the Checks bridge (`checks.load` and `checks.set`), the same writer.
- **A PR opens only on a move into review after Featra starts.** Stories already in review at startup are left alone and
  offered Create PR. Why: opening PRs for every old story on first launch would surprise. _Replaced on 2026-12-26
  (BUG-97): they get their PR too._
- **Base is the feature branch** (`features[parent].branch`), else the repo's base branch. The feature branch is pushed
  only when the remote lacks it. The story branch is pushed with `-u`; nothing is ever forced, and a rejected push shows
  git's reason on the card.
- **An open PR from the story's branch is adopted** (`gh pr list --head --base`, in the project's own repository, not a
  fork's), so a PR the user opened by hand isn't duplicated. A new PR is created with `gh api repos/{owner}/{repo}/pulls --method POST --input -`, its title and body as
  JSON on stdin, so card text never reaches a command line (ADR 0031's rule). Title `STORY-n: title`; body the user
  story, the criteria as a checklist, and "Opened by Featra for STORY-n."
- **The PR is recorded on the owner copy by `system`**, with a `pr` history event, through the card lane.
- **Create PR** shows when GitHub is usable, the story is in review in its worktree with no PR, and nothing is opening;
  also after a failure, with the failure as a note. It is offered whatever the automatic setting, so a failed or skipped
  open can be retried.
- **The repo's required checks count** (`gh pr checks --required`, Dev Lead ruling), or every reported check when the
  repo requires none. Failure beats pending; skipped passes; pending or none changes nothing. Passing writes Verified,
  failing removes it, only when `checksWhere` is CI, through the same `recordEvidence` the local checks use.
- **One poller per project.** It reads at start, then every N minutes. Window focus asks the server (`prs.refresh`),
  which settles a burst of focus changes for 1 second and reads once. Reads never overlap. Merged or closed PRs and the
  PRs of done or cancelled stories aren't read again. Polling stops when the project closes; local mode reads nothing.
- **The chip** is the PR number as a link (full URL in its title), the PR's state, and its checks: words on the card, a
  mark with an accessible name on the Work row. The link opens in the OS browser through a new `app.openExternal`, which
  takes only https links. A PR recorded before GitHub was usable still shows its number, without state.
- **Tests fake `gh` with a script** (`packages/server/test/fake-gh.cjs`) given to the server as `ghCommand`, and the
  remote is a bare repository whose path contains `github.com`, so detection passes and pushes stay on disk. The
  Playwright journey puts the same fake `gh` first on the PATH. The Work list's fixture PR is now a URL, as cards record
  it, so the existing tests' `#15` is the chip's label.

## 2026-11-12 — STORY-11 review fixes

The Dev Lead's review of 0194bbe, fixed in this story:

- **Verified follows the commit.** `headRefOid` is read with the PR. When it isn't the story branch's tip, Verified is
  removed and never granted; a head that moved since the last read removes Verified until its own checks pass. A story
  with a PR has its branch pushed again (never forced) on every move into review, after removing Verified given for an
  older commit.
- **Required checks** (`gh pr checks --required --json bucket,name`), else every reported check. The chip still shows
  every check.
- **Older `pr` values** (`12`, `#12`) show as `#12` text with no link.
- **Windows quoting**: any argument with a character outside `[\w./:{}@+-]` is quoted; commas and `=` were not.
- **Recording the PR** leaves a `pr` someone set meanwhile alone.
- **Adopting** needs the same base and the project's own repository.
- **Pushes** go to the remote GitHub was detected on (`origin` first), not always `origin`.
- **A closed project** forgets its PR reads and notes, and a read that finishes after it closed records no evidence.
- `App.tsx` and `bridge.ts` are under 300 lines (`usePrFocus`, `window-state.ts`).

## 2026-11-12 — STORY-11 review rulings (dev-lead)

- CI Verified is tied to the PR's head commit: a head that differs from the story branch's tip removes Verified and never
  grants it, and every move into review pushes the story branch again (never forced) once it has a PR.
- Verified comes from the repo's required checks (`gh pr checks --required`); only a repo with no required checks falls
  back to all reported checks. A failed or cancelled check removes Verified; skipped counts as passed; running checks
  change nothing.
- Pushing an existing PR's branch on review happens even with "Open story PRs automatically" off: the setting governs
  opening PRs, and keeping an open PR current is part of having one.
- "The worktree's HEAD" means the story branch's tip, so it also works when the owner copy isn't a worktree.
- The chip shows all checks while evidence uses required checks only; accepted for now, with a roadmap item to show the
  difference.
- Older `pr` values (`12`, `#12`) show as `#N` text with no link.
- All other build choices confirmed.

## 2026-11-12 — STORY-57 build choices (story agent, for the Dev Lead to confirm)

ADR 0033 (proposed) records the design. Choices to confirm:

- **Setting.** Two keys in `.featra/config.yaml`, edited in Project settings > Checks: `testReportArtifact` (an
  artifact name or a `gh run download -p` pattern, so `test-report-*` merges per-OS reports) and `testReportFiles` (a
  path or glob inside the artifact, every `.xml` when empty). Off until the artifact is set. Both are checked against a
  safe character set; files can't use `..`, `.` or empty segments.
- **When it reads.** Only when checks run in CI and the story is in review. Once per PR head, when the PR's checks
  finish (passing or failing) and every workflow run of that head has completed. Checks going back to running on the
  same head (a re-run) mean one more read once they finish. No read on the other polls, and never for a head that isn't
  the story branch's tip. A failed `gh` call is tried again at the next poll.
- **Fetching.** `gh run list --commit <sha> --json databaseId,status --limit 20`, then
  `gh run download <id> -p <artifact> -D <temp>/<id>` per run, with fixed arguments through the shared `gh` runner. A run
  without the artifact adds nothing ("no valid artifacts found" is not an error). The XML read is bounded to 32 MB in
  total; files over the bound are skipped with a note. The temp folder is always removed.
- **Refs to report names.** The linked file must be the report's `classname` (equal, or one path ends with the other,
  which covers package-relative classnames), then the exact full name as for local runs. A link without a name needs
  every test of that file to have passed. E2E refs count when the report has them. Playwright's JUnit uses `›`; such a
  link must use the report's own name (noted in the ADR).
- **Merge rule.** Failed anywhere fails; passed somewhere and failed nowhere passes; skipped everywhere is missing.
- **Evidence.** `proven:<n>`/`unproven:<n>` by `system` through `recordEvidence`, only on change. Criteria without a
  linked test are left alone. With no report for a head, every linked criterion is recorded unproven (missing), with a
  note on the card.
- **Head moves.** Proven given for an older head is not removed when the head moves; the new head's report decides,
  once read. This differs from Verified, which is removed as soon as the head is stale. To confirm.
- **Card.** A new proof state `missing` ("Not in the report", warning color) next to "Test failed". The PR section lists
  each reason (for example `AC 2: "open saves" failed.`) and the note, under "Test report". Kept in memory with the
  PR's state, not written to the card.
- **Our CI.** The Gate step sets `FEATRA_JUNIT=test-report/unit.xml`; `vitest.config.ts` then adds the `junit` reporter
  (keeping `default`, plus `github-actions` on GitHub, so the log is unchanged). A new step uploads `test-report/` as
  `test-report-unit` on success or failure. Nothing else in the gate changed. This repo's config does not set
  `testReportArtifact` yet; turning it on for Featra itself is the Dev Lead's call.

## 2026-11-12 — STORY-57 review fixes

- A shorter (package-relative) classname proves a link only when nothing else could be meant; otherwise the test is
  missing, as ambiguous. Reports are merged per resolved file, so one file under two runners' paths is one.
- Proven goes as soon as the PR's head moves or the branch is past it, like Verified; the new head's report proves again.
- Only queued or in-progress runs hold the read back; only completed runs are downloaded.
- Playwright's `›` reads like `>` in links and reports.
- The artifact and files settings refuse a leading `-`.
- No-report note: "CI uploaded no test report matching Project settings."
- Featra's own config sets `testReportArtifact: test-report-unit`.
- vitest's junit `classnameTemplate` exists, but `{filepath}` writes the absolute path; the default classname is already
  the path from the repository's root, so `vitest.config.ts` keeps it.

## 2026-11-12 — STORY-57 review rulings (dev-lead)

- Proven from CI drops as soon as the PR head moves or is stale, like Verified; the new head's report proves again.
- A report path that only matches a link by a shorter suffix counts only when it is unambiguous; otherwise the criterion
  is missing with the reason that the report can't tell the files apart.
- Only `queued` and `in_progress` runs hold the read back.
- Report names and links share one normalizer, so Playwright's `›` and vitest's `>` read the same.
- Our CI keeps vitest's default JUnit classname (the path from the repository root); `{filepath}` would be absolute and
  machine-specific. Confirmed.
- Approved changed expectation: `card.test.ts` "uses the default config" now expects Featra's own config to equal the
  default plus `testReportArtifact: test-report-unit`, because this repo now proves its criteria from CI (ruling 8).
  Still an exact match.
- Other build choices confirmed. Download limits and re-run detection go to the roadmap.

## 2026-11-12 — STORY-12 build choices (story agent, for the Dev Lead to confirm)

- **When Merge is offered.** A story can merge when all of these hold:
  - it is Verified;
  - it is in review up to Acceptance, or already Done;
  - its owner copy is its live worktree, checked out;
  - it isn't merged yet.

  Accept is not needed. The rule is `mergeRefusal` in work-format, which both the server and the Work list and card pane
  use.

- **GitHub mode needs a PR.** Whenever GitHub is usable (`githubUse`), Merge goes through the story's PR. A story with no
  PR is refused ("Open its PR first."). It does not fall back to a local merge.
- **Local merge with plumbing.** The local merge commit is made with `merge-tree --write-tree` and `commit-tree`. Its
  parents are the feature tip, then the story tip, and the merged card is written into the tree. The feature branch then
  moves by `merge --ff-only` where it is checked out, or by `update-ref` with the old value where it isn't. Local
  changes in the feature checkout, or a branch that moved meanwhile, refuse with nothing changed. The lane is held only
  for the local merge, not across `gh`.
- **Head checks.**
  - **GitHub:** the PR head must equal the local story tip. With `checksWhere: local`, the local checks must also have
    settled on that tip.
  - **Local:** `settledHead` (story-checks) must equal the tip. It is null while a run is in flight, and before any run
    it is the head Featra saw on start.
- **Dirty and working refusals.** Every uncommitted or untracked path in the worktree refuses, except the story's own
  card. A session that is running or queued refuses.
- **Conflicts.**
  - On GitHub, `gh pr view --json mergeable` reporting CONFLICTING, or `gh pr merge` saying it can't be cleanly created,
    is a conflict. The files then come from `merge-tree` of the fetched feature branch, and are empty if it can't tell.
  - The story goes to the first active stage by `system` (`conflictedStory`), which also clears a Stopped mark.
  - If sending to the session fails, the move is still recorded, and the failure is logged.
- **After a GitHub merge.**
  - The merged card is committed on the local feature branch. It goes on top of GitHub's merge commit (fast-forward when
    the local branch is behind), or as a two-parent commit if the local branch moved on. It is not pushed.
  - If that commit can't be made, nothing is removed, and the user is told to pull and merge again.
  - The remote branch is deleted with `git push --delete`.
- **Outside merges.** The PR poller re-reads a merged PR while its story still has a worktree and isn't merged, Done
  stories included, and settles it through the same `settle`.
- **The `story.merge` result.** It returns `{ remains }`: the notes for what couldn't be removed, shown in place of the
  button.
- **`request_merge` notice outcomes.** "merge declined" has an empty summary. "merged" has `<feature branch>.` plus
  whatever remains. "not merged" carries the refusal or conflict sentence. A second ask while one waits is refused.
- **The session after a merge.** `retire` stops a running turn and ends the agent. The chat stays and opens as its
  transcript. Resume is not offered for a merged story.
- **The client fake.** The client tests' fake card server now owns a started story in its worktree, and a merged one on
  its feature branch, as the server does. This keeps the real `mergeRefusal` meaningful there.
- **Open: no known head after a restart.** In local mode Featra doesn't know which commit the checks settled on after a
  restart, so Merge is refused as stale until they run again. A Done story can't re-run its checks today. This is a
  roadmap candidate. Resolved by the review fixes below: the card records the checked commit.

## 2026-11-12 — STORY-12 review fixes

- **The checked commit is on the card.** A passing or failing run records `checked:<commit>` in the card's evidence
  history when the commit it checked changes. `settledHead` is the checks' own memory, else the card's commit; never the
  head seen on start. After a restart Merge works on that commit, a Done story included, and refuses any other.
- **CI mode reads CI again at Merge.** Besides the PR head equalling the tip, the PR's checks for that head must pass,
  read through `ciRead` when Merge is clicked.
- **No turn mid-merge, and a second look after it.** `message_session` and Resume refuse while the story merges. After
  the session is retired, settle checks the worktree again; anything uncommitted besides the card keeps the worktree and
  its branch, and is said. This is what protects a PR merged on GitHub outside Featra.
- **The card waits for the feature branch.** After a GitHub merge the worktree's card is written as merged only once the
  feature branch has the card commit, so "Pull it, then merge again" and the poller's retry both work.
- **Smaller fixes.**
  - Only "cannot be cleanly created" or "merge conflict" from `gh pr merge` is a conflict; anything else is an error.
  - A conflict with no files found is an error, not a stage move.
  - git older than 2.38 refuses with "Merging needs git 2.38 or later."
  - A local merge deletes the story's branch from each remote that has it, or lists it when the remote can't be reached.
  - Worktree removal retries briefly while Windows holds a file (card-commit's retry).
  - The remains say how far the local feature branch is ahead of GitHub.
  - `featureBranchOf` is the one feature-branch lookup.
  - chat-manager.ts is under 300 lines (`chat-approvals.ts`).

## 2026-11-12 — STORY-12 review fixes, round 2

- **A remote branch is deleted only when merged.** A local merge deletes the story's remote branch only when its tip
  (from `ls-remote`) is in the feature branch's history, with `--force-with-lease` at that tip. Otherwise it stays and
  the remains say it has commits that aren't merged.
- **Every send to a merging story is refused.** A message typed in the story's chat (`chat.send`) and Send back refuse
  with the busy sentence while it merges, as `message_session` and Resume already did.
- **A verdict with no known commit clears the old one.** It records a bare `checked:`, so Merge after a restart needs a
  new run. ADR 0004 lists `checked:<commit>`; ADR 0034 says the stored commit has the same trust as `verified`.
- **The ahead note is said only when counted.** A failed `rev-list --count` leaves the note out instead of guessing.
- Tested: GitHub saying it conflicts while git finds no files is an error and moves nothing.

## 2026-11-12 — STORY-12 review rulings (dev-lead)

- Nothing is lost by a merge: settle re-checks the worktree after the session is retired and keeps it, with a note,
  when anything but the card is uncommitted; messages, Send back and Resume are refused while the story merges.
- Merge needs Verified for the current tip: local mode uses the commit the checks recorded (`checked:<commit>`, stored on
  the card so it survives a restart); CI mode re-reads CI for the PR head.
- A conflict on GitHub with no conflicting files found is an error and the story stays put.
- A remote story branch is deleted only when its commit is in the feature branch, with a lease; otherwise it stays and
  the user is told.
- After a GitHub merge the local feature branch is ahead of GitHub by the merged card until the user pushes; the
  remains say so.
- The two changed item-14 test expectations are stricter, not weaker. Approved.
- Other build choices confirmed.

## 2026-11-12 — STORY-58 build choices (story agent, for the Dev Lead to confirm)

- **Where and what.** Abandon is in the story's card pane only, not its Work row or session. It applies to stories only;
  a bug is refused ("isn't a story"). Any story that isn't merged or done can be abandoned, New to Acceptance, stopped
  or not. A Cancelled story is offered it only while its worktree is still there. The rule is `abandonRefusal` in
  work-format, used by the server and the card view (`abandonable`).
- **Two calls, one token.** `story.abandonCheck` returns the warning; `story.abandon` carries its token (a digest of the
  files, unpushed commits, tip, remote copies and PR). The story is read again after its turn stops and once more in
  the card lane; any difference refuses with `changed` and nothing done.
- **The Cancelled event is by `user`**, not `system`: it is the user's click. (Flag: the Dev Lead's note didn't say.)
- **Stop, then re-check, then retire.** A running or queued turn is stopped (`chats.stop`), not retired, before the
  re-check, so a stale token refuses without ending the session. The session is retired only after the re-check
  passes. The chat stays as its transcript.
- **One gate for merge and abandon.** `createStoryEnding` replaces Merge's own `isMerging`. Messages, Send back, Resume
  and chat sends take a generic `busy(dir, id)` and refuse with the ending's own sentence. A second Abandon is refused
  as "already being abandoned"; a Merge meanwhile as "being abandoned".
- **PR close failure stops everything before the card.** The session is already retired by then (documented in ADR
  0035); the worktree, branches and card are untouched, and the user can try again.
- **Branches with git, not gh.** The local branch goes with `update-ref -d` at the tip read. Remote copies go with
  `push --force-with-lease=<tip> --delete`, only where the remote tip is the local tip or behind it. A remote with
  commits that aren't here stays and is said. An unreachable remote is said with Merge's note.
- **Worktree story: the card change is committed on the feature branch** with Merge's plumbing (one parent; the
  feature's older copy at a different path is dropped), message `STORY-N: abandoned, kept as Cancelled` or `… card
  discarded`, and published to the local branch only. The worktree's own copy is written too, in case the worktree
  stays. A feature branch that can't take it refuses with nothing removed.
- **No-worktree story:** the owner copy is edited (or deleted) where it is checked out, uncommitted, like a card edit.
- **Ghost cards (ADR 0035).** A card deleted at its owner was shown again from main's older copy. The scanner now asks
  git, for a card whose owner has no copy, whether the owner deleted it (HEAD has it, or the owner's history had it),
  and leaves it out with no problem. This changes owner resolution, so it is in the ADR.
- **The index entry** goes with the next scan, which replaces all owner rows.
- **Shared confirm UI.** Draft Reject's inline alertdialog is now `ConfirmAsk` (focus on Cancel, Escape, focus trap),
  used by both.
- **Discard closes the pane;** Keep leaves it open, showing what stayed (`remains`) as a status line.

## 2026-11-12 — STORY-58 review fixes

The Dev Lead's rulings on the review of 974c646, fixed in a new commit. Each bug has a regression test that failed
before its fix.

- **Loss set.** The warning now lists every commit that goes with the branch: those not on the feature branch and on no
  remote branch but the story's own (`--exclude=*/<branch> --remotes`). A branch pushed with no PR is no longer a plain
  question. The copy says "N commits only on this branch:" rather than "not pushed", since pushed ones are listed too.
  The AC1 server test now expects the PR's pushed commit beside the unpushed one (2, was 1): the ruling changes what is
  lost, not the assertion's strength.
- **Order** (overrules build choice 5): stop the turn, re-check, close the PR, then in the card lane re-check, retire,
  write the card, remove. A PR that can't be closed or a `changed` refusal leaves the session alive; the PR-close test
  now also asserts `m.retired` is empty.
- **Feature-owned stories** are abandonable when the feature branch isn't checked out: the card is changed on it with
  plumbing, and the writable requirement is dropped for a feature-branch owner (`abandonRefusal`, card view, pane).
- **Edits to a hidden card stay visible.** The scanner still leaves a card its owner deleted out of the list, but an
  uncommitted working-tree edit to an older copy is reported as stale. The owner-copies test that asserted `stale: []`
  for an edited copy encoded the wrong behaviour; it now expects the stale copy (Dev Lead approved), and a new test
  keeps unedited older copies silent.
- **Ahead note.** After the card commit, Abandon adds Merge's "<feature> is N commits ahead of GitHub; push it." when
  the feature branch is ahead of its GitHub copy. The two GitHub tests that expected no such note now expect it.
- **One remote delete.** `merge-git.deleteRemote` takes a `safe(tip)` predicate; Merge passes `mergedInto`, Abandon
  "still at the tip the warning read". STORY-12's tests pass unchanged.
- **api.ts** is under 300 lines: Merge and Abandon's handlers moved to `api-story-end.ts`.
- **Copy:** "PR #1 closes".
- **An abandon tried again** (after the worktree stayed) makes no commit when the feature branch's tree is unchanged.
- **ADR 0035** says the token covers file names, not later edits to a listed file, and states the new order, the loss
  set, the feature-owner path, the shared remote delete and that edits to a hidden card are still reported.
- **Disagreement, item 11 (`epicProgress`).** Not a bug: feature cards use the lowercase container statuses
  (`draft`, `approved`, `active`, `done`, `cancelled`; `CONTAINER_STATUSES`, enforced by validate), and only stories
  and bugs use `Cancelled`. So `c.status !== "cancelled"` is right, and "Cancelled" would never match a feature. The
  existing `rollup.test.ts` "counts done features, excluding cancelled" already proves cancelled features are left out
  of epic bars; no change made.

## 2026-11-12 — STORY-58 review rulings (dev-lead)

- The abandon warning lists commits that are only on the story's branch. A commit counts as safe when it is on the feature branch or on any remote branch other than the story's own.
- Order of steps: stop the turn, re-check, close the PR, then in the card lane re-check, retire, write the card and remove. A failed PR close leaves the session running.
- A New story owned by a feature branch that isn't checked out can be abandoned. The card is changed on that branch with git plumbing.
- Approved expectation change: in the owner-copies test, `stale` is no longer `[]`. An uncommitted edit to an older copy of a card its owner deleted is reported as stale, as ADR 0002 requires. Unedited older copies stay silent.
- Abandon adds Merge's "N commits ahead of GitHub; push it." note. Both use one `deleteRemote`, which takes a `safe(tip)` check.
- Retracted ruling (item 11): `epicProgress` comparing with lowercase `"cancelled"` is correct. Feature statuses are the lowercase container statuses, and rollup.test.ts already proves cancelled features are left out.
- Roadmap: abandoning a story in a worktree that has no feature.

## 2026-11-12 — STORY-13 build choices (story agent, for the Dev Lead to confirm)

- **Places are keys:** `project`, `feature:FEAT-N` and `task:STORY-N`. `bugPlacements` offers, in order:
  - a bug under each feature whose status is active;
  - a task on each story or bug in an active stage;
  - the project list.

  `routeProblem` picks the proposal. `takesBug` and `takesTask` are now exported from bugs.ts, and both use them.
  ADR 0036.

- **Done stays Done by construction.** A Done feature or a finished story is never a choice. `bug.file` checks the
  place again at Create, so a feature that went Done in the meantime is refused (`placeGone`) and never written to.
- **The changed place rides on the approval.** `chat.approve` has a new optional `option`, kept only with Allow. The
  desk refuses an option that isn't one of the `choices` in the request's input (`badOption`) and keeps the card
  waiting.
- **report_bug has request_merge's shape.** It answers once the user is asked. Its notice says one of:
  - "filed: BUG-N under FEAT-X.", "filed: BUG-N on the project bug list." or "filed: a task on STORY-N.";
  - "declined";
  - "not filed:" and why.

  Its approval's `story` is `Bug "title"`, which keeps the card past the Dev Lead's turn, as a merge request's does.
  Story sessions are refused with "Tell the Dev Lead what you found."

- **Who files.** New bug is `by: user`. The Dev Lead's bugs are `by: session:<lead>` (`spawner`).
- **Where it's written.**
  - Owner checked out: the file is written there, uncommitted. A new card uses `createExclusive` and reallocates its
    ID on a name clash.
  - Owner not checked out (a started feature's branch, or main when main isn't the checkout): one plumbing commit via
    `commitCardOn`, with the message `BUG-N: bug filed` or `STORY-N: bug task added`. `commitCardOn` is extracted from
    STORY-58's Abandon, which now uses it too.
- **IDs** are allocated past every copy's IDs, so a bug on a feature branch and one on main never share a number.
- **The task text** is `Fix bug: <title>`. It is logged as a `content` event on tasks, like a card pane edit.
- **The bug card** starts at the first stage, with `origin: bug`. Its description is the user's text, then
  "Suspected cause: ID title". No new frontmatter field.
- **Work list shape.** `WorkList.bugs` holds bugs with no feature. It is optional and left out when empty, so existing
  list assertions are unchanged. The no-feature row now holds only stories. Work shows "Project bugs" after the epics,
  with "No project bugs" when the list is empty. Bug rows show a bug icon (role img, "Bug"), both under features and on
  the list.
- **New bug** is a button above the list. The form's cause select lists features, then story and bug rows in Work's
  order. The placement is asked for again on every cause change.
- **Bug found while building, with a regression test.** `fileBug` added a task with `test: null`, a field tasks don't
  have, so the card in memory differed from the one written. The server test failed first. The task is now
  `{ text, done: false }`.
- **Changed existing assertions:** mcp `stdio.test.ts` and desktop `mcp-bundle.test.ts` list the tools, and `report_bug` is appended to their expected
  list.

### STORY-13 Dev Lead review rulings, applied (PR #46)

1. **Stale scan.** The scan keeps each copy's commit (`Collected.heads`). `commitCardOn` takes a guard
   `{ parent, create? }`: a tip other than `parent` is `moved`, and a new card whose path or ID the parent's tree has
   is `taken` (the server allocates again). Abandon passes the same parent. Deviation: the outcome is `moved`, with
   its own message ("The branch X changed while the bug was being filed. Try again." / `featureMoved`), not `busy`,
   since nothing is busy.
2. **Real-repo tests** (bug-filing-review.test.ts): a story its feature branch owns with no worktree; a project bug
   by plumbing when main isn't checked out; a bug written in the folder that has the feature out; a taken ID on a
   branch and on disk.
3. **Feature Done by Create:** report_bug already said "not filed: <placeGone>"; a test now proves it. No product
   change.
4. **New bug:** each ask for places has its own key, and its answer and the user's pick hold only for it, so no
   earlier error, places or pick carry over. A refusal asks again and keeps why. `reset()` clears the pick. The
   "after Cancel" test also passes on the old code (every proposal set the place), so it guards the reset only.
5. **E2E:** file-bug.spec.ts changes Place it before Create in New bug, and adds the Dev Lead's report_bug: the fake
   agent calls the real MCP tool ("report_bug" turn), the user changes the place, Creates, and the notice is checked.
6. **`option` only on app requests** (`ToolRequest.app`); an agent's own tool is refused `badOption`.
7. **Being worked = owned by its worktree.** `takesTask` and `routeProblem` take the state; ADR 0036 updated.
8. **Cancelled:** `askChoice` answers `"cancelled"` when the desk forgets the chat; report_bug's notice is "not
   filed: the request was cancelled". request_merge is unchanged. Note: today a chat is forgotten only as its project
   closes, which also marks it closed, so the notice is dropped then; the test proves it at the bug-request level.
9. **`subject`** on app requests, carried through chat events, the chat list and the reducer; report_bug uses it.
10. **No copy:** the task path refuses with `readOnlyReason`.
11. The order test asserts a literal (6).
12. Create and Cancel return focus to New bug.
13. api.ts (a `card(params)` helper) and test/harness.tsx (bug fakes in test/bug-server.ts) are under 300 lines.

**Changed existing assertions:** bugs-ids-validate.test.ts and bug-filing.test.ts call `routeProblem` and the
placement rules with the state (ruling 7), and the order test's expectation is the literal 6 (ruling 11);
report-bug.test.ts expects `subject: Bug "..."` and no `story` on the approval (ruling 9).

**Roadmap, not now:** Work filter chips; a cancelled outcome for request_merge.

## 2026-11-12 — STORY-13 review rulings (dev-lead)

- Build choices confirmed: placement keys (`project`, `feature:FEAT-N`, `task:STORY-N`), `routeProblem` as the only source of the proposal, `commitCardOn` shared with Abandon, and ADR 0036.
- A plumbing write checks the branch tip it scanned. When the branch has moved, the result is "moved" (not "busy") and the user is asked to try again. A new card is refused when its path or ID is already in the parent's tree. Accepted the developer's "moved" naming.
- A story still being worked means its card is owned by its worktree. A story already merged into its feature is not offered a task; the bug goes under the feature.
- `option` on an approval is accepted only on app requests, never on an agent's own tool. Approvals have a `subject` instead of overloading `story`.
- report_bug says "not filed: the request was cancelled" when the Dev Lead's chat ends before the user answers. Today the notice can't reach a closed chat; noted on the roadmap.
- Approved expectation changes: tool lists gain `report_bug`; routing tests pass the story's state; the order test asserts a literal; report-bug expects `subject`.
- Roadmap: Work filter chips for the project bug list; a cancelled outcome for request_merge; delivering notices to a chat that ended.

## 2026-11-12 — STORY-14 build choices (story agent, for the Dev Lead to confirm)

ADR 0037 records the design. Choices made while building it:

1. **Accept, then the PR, in one write.** With GitHub usable and `openFeaturePrs` on, Accept pushes the feature
   branch and opens (or adopts) its PR first, then records `accepted` and the PR on the feature branch in one card
   commit. If the PR can't open, Accept is still recorded and the card offers Create PR.
2. **`openFeaturePrs`** is a project config key (default true) beside `openStoryPrs`, in Project settings' Pull
   requests section as "Open feature PRs automatically".
3. **Feature cards write `pr`.** `serializeCard` wrote `pr` only for stories and bugs, so a feature's PR was lost on
   write. It is now written for a feature once it has one (regression test in work-format feature-end.test.ts, which
   fails on the old code); features without a PR serialize as before.
4. **Local checks run in a temporary detached worktree** at the feature branch's tip, removed after; the verdict is
   kept in memory per commit, so a restart runs them again. CI checks are read from the feature's PR at that commit.
5. **The facts Merge to main waits on are read fresh** on the PR interval, on focus, and when the feature branch or
   main moves, only for accepted features. Precedence of the reason shown: conflicts, behind main, no PR, PR closed,
   branch ahead on GitHub, then checks.
6. **A feature branch that GitHub's copy is behind on is pushed** during that read (never forced), so the PR's head is
   the local tip and CI runs on it. One with commits GitHub has and this computer doesn't blocks the merge.
7. **Main moving on:** a notice with outcome `behind main` goes to the Dev Lead once per main commit, naming
   conflicting files. The Dev Lead is the chat that drafted the feature, else the parent chat of a story session
   under it. Featra never merges main in itself.
8. **Local merge publishes main only when its checkout is clean** (`publish(..., clean=true)`); otherwise it refuses
   with "main has local changes. Commit or stash them, then merge again." and main is untouched.
9. **Done only by the merge,** by `system`, with `merged` and the PR in its history. After a GitHub merge the Done card
   is a commit on local main on top of GitHub's merge commit, and how far main is ahead of GitHub is said.
10. **Ownership moves to main by itself** once main has the branch's tip and the branch isn't checked out; nothing is
    copied. A checkout of the feature branch keeps its cards there and the merge says so. Feature branches are kept.
11. **Open on the feature row.** An active feature's card couldn't be opened from Work (Open was only on approved
    features), so Accept was unreachable. The row now offers Open once the feature's end applies (Accept is open to it,
    or it is accepted). start-feature.spec.ts's "no Open FEAT-2 on an active feature" still holds: that feature has
    no stories done.
12. **A Done feature isn't "merged"** on its card view: `merged: true` is for stories merged into their feature only.
13. **Splits for the lint limits:** feature-end.ts (end, Accept, PR, merge), feature-facts.ts (the facts and the
    notice), feature-merge.ts, feature-checks.ts, feature-pr.ts, feature-look.ts; the client's fake feature actions
    are in test/card-server-features.ts.

**Changed existing assertions:** none. Existing fakes gained the new parameters (card-server's `mergeOf`,
checks-server's `openFeaturePrs`, ProjectChecks.test.tsx's view gains `openFeaturePrs`).

**Roadmap, not now:** deleting merged feature branches; a Dev Lead for features with none found.

### STORY-14 Dev Lead review rulings, applied (PR #47)

1. **B1, judged commits.** Reading the facts returns `Judged { facts, tip, baseTip }`. Merge to main, in the card
   lane, refuses `moved` when the feature branch or local main isn't at what was judged; on GitHub also when the PR's
   head isn't the judged tip, and `gh pr merge --match-head-commit` gets the judged tip. The check no longer pushes;
   the read pushes a branch GitHub is behind on before judging (`pushBehind`).
2. **B2, outside merges once.** Settling is skipped when main's copy of the card is already Done and merged. A PR
   merged at a head other than the local tip gets the PR fact `merged`, which blocks first with "Its PR merged without
   this computer's latest commits." and is never settled. The settle notice adds "main is N commits ahead of GitHub; push it.".
3. **Should-fix 2, main's checkout.** Build choice 8 (clean checkout) is replaced: the fact `baseBusy` is main's
   uncommitted files that the merge changes, plus the card's path (feature-base.ts). It shows before the button is on
   and is checked in the lane before the local publish and before `gh pr merge`. Featra's own card edits elsewhere
   don't block. `publish` and `cardOnBranch` lost their `clean` parameter.
4. **Should-fix 3, BUG-20.** Test links whose names have balanced parentheses read as none. Filed as BUG-20 under
   FEAT-6 (origin bug), fixed in card.ts with a regression test that failed first. STORY-12, 13, 14 and 58 now resolve
   17 of 17 acceptance-criterion links (0 before).
5. **Should-fix 4.** The Dev Lead's notice is recorded as told only once `notify` succeeds.
6. **Should-fix 5.** Tests for Accept retried after its PR opened and its card write failed, the checks' worktree
   removed after a failed and a hung run, GitHub ahead blocking without a push, and the notice with no Dev Lead.
7. **Nits.** `safeBranch` and a full refspec on the push; verdicts keyed by tip and check command; `active.delete` in
   a finally; `git worktree prune` before each run; one refusal (`noBranch`) for a missing branch; Create PR in local
   mode refuses with GitHub's `noRemote`; `aria-describedby` on the disabled Merge button; "Checking…" before the first
   read; the configured base branch in "Merge to <base>"; the orphan JSDoc removed; the client fake-rule test unlinked
   from AC5 (AC5 links the server tests).
8. **Rulings recorded:** Open on the feature row is approved; the notice lists the first three files, then "and N
   more"; dropping the notice with no Dev Lead is fine (finding one is on the roadmap).
9. **Should-fix 1 withdrawn** (Dev Lead ruling). An accepted feature can still be set Done by hand through
   `checkTransition`, and evidence.test.ts keeps expecting that. Until a local-mode merge made with the git CLI makes
   the feature Done (roadmap), setting Done by hand is the only way to close a feature merged outside Featra.
10. **Verdicts keyed by tip and command** have a test: a passed run at the same commit doesn't count once the check
    command changes (it fails with the key on the tip alone).

**Changed assertions in this PR's own tests:** feature-end-local's "leaves main alone" now puts an untracked file the
merge would overwrite on main (an unrelated local change no longer blocks); expected feature ends gain `base: "main"`;
an accepted feature with no facts yet expects "Checking…" instead of no reason; the client's Merge label takes the base.

**Roadmap, not now:** a local-mode merge to main made with the git CLI making the feature Done.

## 2026-11-13 — STORY-14 review rulings (dev-lead)

- Build choices and ADR 0037 confirmed, as amended by the review.
- Merge to main merges only the commit whose checks passed. When the feature branch, local main or the PR head moved after the checks, it is refused with `moved`. The auto-push happens while reading, before the checks are judged, never between the checks and the merge.
- Settling a merge done outside Featra happens once. A PR merged at a head other than the local tip is never settled; the card says why.
- Main's checkout blocks a merge only when the merge would overwrite one of its uncommitted files. Featra's own uncommitted card edits on main are normal and don't block. The reason shows before the button is on.
- Withdrawn: refusing a manual `active → done` on a feature. Until a git CLI merge in local mode makes the feature Done, manual Done is the user's way to close it. `evidence.test.ts:133` is unchanged.
- BUG-20 (test links with parentheses read as none) is fixed in this PR with a regression test; 17 of 17 AC links on STORY-12, 13, 14 and 58 now resolve.
- Approved changes to this PR's own test expectations: `base: "main"` on feature-end objects, "Checking…" before the first read, the base name in the Merge label, and the "leaves main alone" test using an overlapping file.
- Roadmap: a local-mode git CLI merge to main makes the feature Done.

## 2026-11-13 — FEAT-7 shaping (user and dev-lead)

- **STORY-15 is trimmed to its gaps.** Counts, stage-split bars, epic bars and "+N added" already ship. What is left is
  the stage breakdown on hover or focus, and showing the origin of added items.
- **The scope baseline moves to the moment the feature goes in progress** (Start feature), replacing approval
  (STORY-51). The burn-up starts at the same moment, so the chart and "+N added" always agree. Stories added between
  approval and start are planned scope.
- **The burn-up lives in the feature progress pane.** It counts what the progress setting counts (stories or tasks),
  one point per day plus now. Bugs count as added scope. No forecast.
- **The feature progress pane** opens from the feature's chat and from its row in Work, so features without a chat have
  it too.
- **The stage board** is a List and Board toggle in Work. Every stage is a column, New through Done, for all features or
  one. Cards are compact: ID, title, feature tag, PR chip, and a mark when the story waits on the user. No dragging.
- **BUG-21** (PR refresh test counted reads before the first one) is fixed on main in PR #49; the test waits for both PR
  pollers to settle.
- **Order:** STORY-15, STORY-24, STORY-16 (it needs the pane), STORY-17.

## 2026-11-13 — STORY-15 build choices (story agent, for the Dev Lead to confirm)

- **The baseline is derived from `history[]`, not stored** (ADR 0038): the first status event that moves the feature
  into `active` or `done`. Start's existing approved → active event is the fact; Start writes nothing new. A feature
  written as in progress by hand, with no such event, uses its `created` time.
- **Approval no longer writes `baseline`.** Stored approval baselines are ignored, not migrated: the key stays in
  `extra` and round-trips, nothing reads it. Migrating would mean writing to cards Featra doesn't own at that moment.
  `baselineOf` and `Baseline` are removed; `LEGACY_BASELINE` names the key for tests.
- **Added means joined strictly after the baseline.** Joining in the same instant as Start is planned scope.
- **The burn-up starts at the baseline** and is empty for a feature that never went in progress or has no items.
- **Wording.** A feature's bar: "done", "needs your Accept" (the wording Done refusals use), "in review", "in progress",
  "not started", in bar order, cancelled left out. An epic's bar: the feature status labels in lower case, in bar
  order (done, in progress, approved, draft). The Scope cell shows "+3 added: 2 stories · 1 bug", leaving out a kind
  with none; the old "+N added" stays as the fallback when no breakdown is sent.
- **Accessible pattern.** A bar with a breakdown is a focusable `role="img"` named by it (`aria-label`), and shows a
  tooltip while hovered or focused; Escape hides it (WCAG 1.4.13). The tooltip is `aria-hidden` so a screen reader hears
  the text once. A bar with nothing under it stays decorative. The tooltip sits above the bar because the list clips
  below.
- **Code layout.** Tones, bar slices and breakdowns moved from work-list.ts to a new work-tones.ts, to keep files near
  300 lines.
- **Superseded:** ADR 0023's stored baseline and its "first story In Progress" fallback; CONTEXT.md's Scope baseline.

## 2026-11-13 — STORY-15 review fixes

- **Old approval baseline in e2e.** `apps/desktop/e2e/approve-reject.spec.ts:45` expected the approved card to contain
  `baseline:`; under AC2 it now expects it not to (`.not.toContain("baseline:")`). No other old-baseline leftovers in
  apps/desktop/e2e.
- **Bug: hand-started feature baseline.** A feature in progress with no recorded move into progress used its `created`
  time, before approval, so planning-time stories counted as added. It now uses the later of `created` and its last
  recorded status change. Regression test in rollup.test.ts, which failed first. ADR 0038 says so.
- **Tooltip state.** Hovered and focused are tracked apart and either shows the tooltip; Escape dismisses it until the
  next hover or focus. The tooltip only repeats the accessible name, so `pointer-events: none` is acceptable.
- **Dead code removed:** the client's `WORK_COPY.added` and its fallback in the Scope cell, `ScopeSummary.addedLabel`,
  and `originForNewItem` (no product callers).
- **One wording:** `NEEDS_ACCEPT` ("needs your Accept") is exported from evidence.ts and used by the Done refusals and
  the feature bar's breakdown.
- **Assertions changed by STORY-15** (AC2's approved rule change, or removal of a removed function's checks):
  - approve-reject.spec.ts:45: `toContain("baseline:")` became `.not.toContain("baseline:")`.
  - rollup.test.ts: `addedLabel` "+4 added since start" removed; the `originForNewItem` "planned" check and the test
    "new items are `added` after the baseline and bugs are always `bug`" removed.
  - card-approval.test.ts: two `originForNewItem` checks ("planned", "added") and the `addedLabel` "+1 added since
    start" check removed.
  - The earlier STORY-15 changes, from the build: rollup.test.ts baseline tests, card-approval.test.ts baseline
    blocks, draft-review-approve and draft-review-scope `baselineOf` checks, feature-start's `extra.baseline`, and new
    fields in the work-list normalizer and server-watch fixtures.

## 2026-11-13 — STORY-15 review rulings (dev-lead)

- Build choices confirmed: the scope baseline is derived from `history[]` (the feature's first move into active or
  done), never stored; approval no longer writes `baseline`; stored approval baselines are ignored and round-trip
  untouched; "added" means joined strictly after the baseline. ADR 0038 confirmed.
- The fallback for an active feature with no recorded move into progress is the later of `created` and its last
  recorded status change (review fix, with a regression test).
- Every changed assertion encodes the old approval or first-story baseline rule, or tested a function removed for
  having no product caller. None is a weakening. Approved under the AC2 rule change.
- The bar is a focusable `role="img"` with the breakdown as its name; the tooltip only repeats that name, so
  `pointer-events: none` is acceptable.
- Roadmap: the Scope cell's own tooltip listing added items; a baseline marker on the burn-up.

## 2026-11-13 — STORY-24 build choices (story agent, for the Dev Lead to confirm)

- **One pane on the right.** The progress pane and the card pane share one slot, handle and width (`SidePane`, over
  `useDockedPane` and `PaneHandle`): opening either replaces the other, in Work and beside a chat. Two panes side by
  side would squeeze the list or the chat below its minimum. A card opened from the progress pane carries "Back to
  FEAT-N progress", so the pane is one click away again.
- **Which chat leads a feature.** No new link: a chat leads a feature it drafted (`drafted-by`) or one whose story
  session it spawned (`story.parent`), as ADR 0027 and ADR 0028 already define the Dev Lead. A story session leads
  nothing. When a chat leads several, Feature progress opens the newest (highest id). Rule in
  `work-format/src/feature-progress.ts` (`featuresLedBy`).
- **The feature row.** An icon button (named "Feature progress of FEAT-N", titled "Feature progress") beside the title
  of every feature row with a card. An icon, not a word, so the name cell still reads as the title alone (work-list
  test AC2 reads that cell). The row's own toggle still opens its stories; Open and Review draft are unchanged. The feature's card stays
  reachable through **Card** in the pane's bar.
- **Branch.** `FeatureRow.branch` is the feature branch while it owns the feature's card (ADR 0002), set by
  `buildWorkList` from the owner it already resolved; absent while main owns it ("None" in the pane). Optional in the
  normalizer, so older servers and fixtures still read.
- **Waiting on the user.** A story is marked "Waiting for you" when it is in Acceptance (`awaiting`), or its session
  waits on an approval or a question. A session waiting for a reply waits on its Dev Lead, so it isn't marked
  (`waitsOnUser`).
- **A story's click.** Its latest session's chat when the project still lists it (`storyChat`), else its card.
- **Live, no tokens.** The pane reads the Work list its host already watches (`work.watch`, ADR 0016) and the chat
  list App already has; it opens no new watch and makes no call. `useChatDraft` became the pure `chatDraft(list,
  chat)` so ChatDraft watches the list once for both the draft and the progress pane.
- **Burn-up slot.** The pane leaves a marked place for STORY-16's chart between the counts and the stories; nothing
  is built there.
- No ADR: the shared slot reuses ADR 0017's docked pane, and the Dev Lead link is ADR 0027's. No existing assertion was
  changed.

## 2026-11-13 — STORY-24 review fixes

- **One docked frame.** `DockedAside` (pane id, label, id, actions, Close, focus on open, Escape, width) is the frame of
  both the card pane and the feature progress pane. It lives in its own `DockedAside.tsx`, not `SidePane.tsx` as
  asked: `SidePane` imports `CardPane` and `FeatureProgress`, so their importing it back would break `import/no-cycle`.
  The bar's actions and Close now sit together at its end (`.pane-actions`), so the card pane's back link moved next
  to Close.
- **One warning badge.** "Waiting for you" uses `.badge-review`; `.badge-wait` is gone. The class keeps its name
  because `badge-contrast.test.ts` reads it.
- **The row's button toggles.** `CardSelection` has `close`; a second click on a feature row's progress button closes
  the pane, as the chat's button does (regression test failed first).
- **Focus tests.** Closing a card opened from the progress pane puts focus on Feature progress in a chat, and on the
  feature row's progress button in Work when the story's row is collapsed (`feature-progress-focus.test.tsx`).
- **Leader pick.** A chat that leads several features opens active first, then approved, draft, done, then the newest
  id (`featuresLedBy`; regression test failed first).
- **Waiting.** `waitsOnUser` uses `isAsk`, now exported from `chat-list.ts`.
- **Stories heading.** The section and the list are named by the "Stories" heading (`aria-labelledby`); the list keeps
  its name because the component and e2e tests find it by it.
- **ADR 0017 amended:** the right slot holds the card or the feature progress pane, one at a time.
- **Branch wording (Dev Lead ruling).** `featureBranch`: the branch name while the feature branch owns the card, "Not
  started" for a draft or approved feature, "Merged" for a done one, "None" otherwise (a cancelled feature, or one
  main owns while active). Unit-tested for the three cases; the pane test adds Not started and Merged.
- **The pane's Card button** is named "FEAT-N card".
- **Assertions changed (all STORY-24's own, made stronger or renamed):** the component tests find the Card button as
  "FEAT-2 card" (both the click and the gone-feature absence check); the e2e checks "In Progress" on that story's own
  line, and that the opened chat is that story's session (its sidebar row is current and the log names its id); the
  work-format test "is the features the chat drafted, newest first" is now titled "…, the active one first", with
  its assertion unchanged. The shared helpers of `feature-progress.test.tsx` moved to `test/progress-fixtures.tsx`
  unchanged. No other assertion changed.

## 2026-11-13 — STORY-24 review rulings (dev-lead)

- Build choices confirmed: one right pane (card or feature progress, one at a time, sharing `DockedAside` and the
  docked width); a chat leads a feature if it drafted it or started one of its story sessions (ADR 0027/0028), no new
  link; the leader pick prefers active, then approved, draft, done, then newest id; waiting on the user is Acceptance
  or a session waiting on an approval or a question (the Inbox's set, via `isAsk`); the pane reads the existing watch,
  no polling, no agent calls. No new ADR; ADR 0017 amended.
- `DockedAside` in its own file instead of SidePane.tsx is accepted: it avoids an import cycle.
- Branch wording: the branch name while the feature branch owns the card, "Not started" before Start, "Merged" when
  done, "None" otherwise.
- No existing assertion was weakened; the developer's own new assertions were made stronger.
- Roadmap: one shared "leads a feature" rule in work-format; a feature picker in the chat header.

## 2026-11-13 — STORY-16 build choices (story agent, for the Dev Lead to confirm)

- **Where the series is built (ADR 0039).** The existing `burnUp` in rollup.ts builds it; there is no second builder.
  `buildWorkList` puts `burnUp: { since, points }` on a started feature's row: the scope baseline and the change points.
  The row carries no days, so time passing never makes the server push.
- **Days.** The client samples the change points per local day at render time with work-format's pure `burnUpDays`:
  the baseline, then each local midnight after it (the values just before it, labelled with the day that ended), then
  now. The time zone is the user's. A feature started mid-day has that part day as its first day. Daylight saving
  changes give one point per day (unit-tested in New York).
- **AC2 by construction.** The now point is the feature row's own `progress` count, so the chart ends where the row
  says. Stories mode counts stories and bugs as the row does. Tasks mode weighs each item by the tasks it had then
  (`tasksAt`, replayed from `content` events, which record the replaced task list), and a done item counts all of them.
  Ticks are not in the history, so open items' ticks show only in the now point.
- **Uncommitted changes (AC4).** The list is already built from owner copies, working trees included, and pushed by the
  existing watch; the chart follows each push. No polling, no agent calls. Proved on a real git repo with an
  uncommitted change in a feature worktree (`burn-up-scan.test.ts`), in the component test, and end to end.
- **Drawing.** Plain SVG, two step lines and a baseline axis. Scope is the not-started grey (`--tx3`), dashed; done is
  the done green (`--ok`). Only the first and the last day are labelled. No timer: a pane left open across midnight
  shows the new day on the next push (roadmap).
- **Accessibility.** The image is named "Scope 7 stories · Done 3 stories, since Nov 11", and a visually hidden table ("Burn-up by
  day") gives every point. The legend and day labels are hidden from screen readers since the name says the same.
- **AC6 copy.** "The chart starts when the feature goes in progress."
- **Heading "Burn-up chart", not "Burn-up".** STORY-24's pane test finds the FEAT-3 pane by its title heading,
  "Burn-up" (the fixture feature's title). A chart heading of the same name made that query match twice. The
  assertion is unchanged; the chart's heading is named "Burn-up chart" so the two never collide.
- **Test seam.** None in the product: the chart reads the clock when it mounts (a lazy `useState`), and the pane keys it
  by the row's burn-up and count, so each change to the row redraws it to the clock of that moment. Tests fake `Date`
  and the time zone only. (The optional `now` prop on `FeatureProgress` was dropped in review: nothing passed it.)
- **No existing assertion changed.**
- **Roadmap:** a midnight redraw while the pane is open; task ticks in the history.
- **Windows e2e waits (Dev Lead: fix the wait, never weaken the assertion).** PR #54's first CI run failed E2E
  (Windows) twice on two specs that STORY-16 doesn't touch. The list build with the burn-up takes 2–5 ms on the
  project's 100 real cards, so the change didn't slow the server; the specs were timing-fragile:
  - `merge-story.spec.ts` polled for the story's worktree to go, then read its local and remote branches at once. The
    merge removes the folder before it deletes the branch (`removeStory` in merge-git.ts), so on a slow runner the
    branch was still there. Both branch checks now poll the same condition, up to 30 s.
  - `progress-breakdown.spec.ts` waited the default 5 s for Approve's commit (a clean `git status`). The same wait is
    in 16 specs, so all of them now give it 30 s, within the 60 s test timeout.
    No assertion changed: each expects the same value, now with a fitting wait.

## 2026-11-15 — STORY-16 review rulings (dev-lead)

- Build choices confirmed: `burnUp` is extended, one series builder; the row carries `{ since, points }` (now with its
  `unit`) and the client samples local days, ADR 0039 confirmed; tasks are replayed from `content` events and ticks show
  only at Now; no forecast, with the guard test.
- The Windows e2e wait fixes strengthened waits and weakened no assertion.
- Review fixes:
  - The series itself ends at the row's count: the AC1 and AC2 stories tests check its last change point against the
    row. A status edited by hand (no history event) made the series disagree with the row, a bug: the last change point
    now follows the cards' current state, placed at the last recorded change (regression test failed first, "follows a
    status edited by hand, with no history event, from the last recorded change").
  - The unused `now` prop on `FeatureProgress` is gone. The chart reads the clock once per mount and is keyed by the
    row's burn-up and count, which satisfies React's purity rule and redraws on each change, as ADR 0039 says.
  - `burn-up.ts` imports `Count` from work-list-types instead of repeating it.
  - The scope baseline is computed once: `buildWorkList` passes `scopeSummary`'s baseline to `burnUp` (an optional
    parameter that defaults to `scopeBaseline`).
  - The FeatureProgress JSDoc is re-wrapped.
  - The legend and the image name say the unit in both modes ("Scope 6 tasks · Done 3 tasks", "Scope 1 story"),
    tested in work-format and in the pane. The row's burn-up carries `unit`.
- Assertions changed, all STORY-16's own: the chart's names gained their unit ("Scope 2 stories · Done 0 stories, since
  Nov 1", and so on) in the component and e2e tests; the work-format AC1 and empty-feature expectations gained
  `unit: "stories"`, as did the server AC4 test's `toEqual`; new assertions were added as above. No assertion from another story changed.
- Roadmap: a done or cancelled feature's burn-up ends when it finished; the screen-reader table summarises by week for
  long features.

## 2026-11-15 — STORY-17 build choices (story agent, for the Dev Lead to confirm)

- **Where the layout is remembered.** In the app's UI state (`ui-state.json` in userData, beside the card pane's
  width), as `boardProjects`: the project folders that show the board. Not `.featra/config.yaml`: how one person looks
  at Work is theirs, not the team's, and the config file is committed. The field is left out while every project shows
  the list, so existing UI-state files and exact assertions read unchanged. Rules in `client/src/work-layout.ts`.
- **Stages reach the client.** The Work list now carries the project's stages in order, each with its stage pill's
  tone (`WorkList.stages`, from `buildWorkList`). Optional in the normalizer only (see the review rulings: no fallback). The board groups the list's rows in `work-format/src/stage-board.ts`
  (`stageBoard`, `boardFeatures`, `boardFilter`); it computes no second rollup (ADR 0003, ADR 0016).
- **Bugs on the board.** A bug under a feature is a card in its stage with the bug icon, as in the list. The
  project's bugs (under no feature) stay in their own list (STORY-13) and are not on the board. A cancelled story is not
  on the board: Cancelled is not a column (it is not New through Done).
- **A story under no feature** shows only with All features, without a feature tag.
- **The feature filter** takes the place of the status chips while the board shows, in their style (`.wfilter`,
  `aria-pressed`). It is not remembered; a chosen feature that leaves the list falls back to All features.
- **The toggle** is the existing `SegmentedControl` (a radiogroup, its checked radio is the pressed state), labelled
  "Layout"; it gained an optional `label`. It sits in a new header row at the top of Work.
- **Scrolling.** Columns share Work's width (at least 152 px each) and scroll vertically on their own. The board
  scrolls sideways inside Work only when they don't fit (at the app's minimum size); the window never does.
- **The card.** The whole card is one button (ID and title) that opens the card pane; the PR link sits above it and
  stays its own. Escape returns focus to the card's button.
- No ADR: the layout reuses the UI-state store, and the stages ride the Work list of ADR 0016. The e2e `sizeTo` helper
  moved from `card-pane.spec.ts` to `app.ts` unchanged, so both journeys share it. No existing assertion was changed.

## 2026-11-15 — STORY-17 review rulings (dev-lead)

- **Confirmed build choices.**
  - The board groups the Work list's rows, with no second rollup (ADR 0003, ADR 0016).
  - The column order comes from `config.stages`.
  - The layout is remembered as `boardProjects` in `ui-state.json`, keyed by project folder (ADR 0016's live list,
    the existing UI-state store; no ADR needed).
  - Bugs under a feature show on the board with the bug icon; cancelled stories and the project's bugs are left out.
  - The feature filter replaces the status chips while the board shows.
  - Read-only, with a guard test: nothing draggable, and a drag and drop changes nothing.
- **Review fixes.**
  - The feature tag's tooltip showed under the card's full-size button: the tag now sits above it
    (`position: relative; z-index: 1`) and is named by its feature's ID and title (`aria-label`).
  - A card whose stage the project's config does not list is left off the board on purpose (card validation already
    reports it as a problem). Said in `stageBoard`'s doc comment and asserted by a unit test.
  - Column titles are level-2 headings, so the board skips no heading level under Work's title.
  - No older-server fallback: the Electron app ships client and server together, so the columns always come from the
    list's `stages`. `stages` stays optional in the normalizer only; `boardStages` and its test are gone.
  - `withWorkLayout` returns the state unchanged when the project already shows that layout (unit test). The PR's own
    unit test had asserted that choosing Board again moved the project to the end of `boardProjects`; it now asserts
    the order is kept.
  - A JSDoc line over 120 characters in `apps/desktop/e2e/app.ts` was rewrapped.
  - CI: the e2e clicked the "Board" label's text, which the segmented control's radio covers on Ubuntu; it now checks
    the radio, as the other e2e specs do.
- **Roadmap.** Added to ROADMAP.md: forget a removed project's board layout; remember the feature filter per project;
  the stale-copy mark on board cards; optional WIP limits or age per column.

## 2026-11-15 — BUG-23 build choices (story agent, for the Dev Lead to confirm)

- **Product race, not a test race.** The reading that the card was read before the PR link was written does not hold:
  `move` and `moveOn` wait for `prs.idle()`, which waits for every PR open in flight, and an open is tracked the moment
  a scan sees the move. The cause: Featra's own card writes are atomic, but a writer outside Featra (a session's file
  tools, an editor, git; in the test, `card-repo.ts`) empties the card before it writes the new text, and a debounced
  watch scan in between can't parse it. The scanner (`work-scan.ts`, `resolve`/`deletedAtOwner`) classes an owner copy
  that exists but can't be parsed as deleted at its owner (STORY-58), so the story is hidden although its main and
  feature copies exist. `story-prs.ts` told a move into review from the scan just before, so the next scan saw the
  story as new and opened nothing (or pushed nothing again). The failed run took 353 ms against about 1 s when it
  passes: no push or `gh` call happened. The same drop makes story checks clear the check state shown on the card and
  start a needless run (`story-checks.ts`); the deeper fix is BUG-24.
- **Behaviour change.** A story that disappears and later comes back already In Review now opens its PR or pushes
  again, where it used to be ignored. Accepted.
- **Fix.** Each watched project keeps every story as last seen (`known` in `watchProject`); a move into review is told
  from that, so a scan that left the story out isn't the story leaving. A story never seen before that arrives in
  review is still left alone, as before. Story checks (`story-checks.ts`) don't miss a run on a drop, but the drop
  clears the check state shown on the card and starts a needless run; that is left to BUG-24's scanner fix.
- **Deterministic regression.** The harness gained `moveCaughtMidWrite` (`story-prs-world.ts`): it empties the card,
  lets a scan read it, then writes the new text. Only the file write is staged; scanner, watch and story PRs are the
  real code. Two tests in `story-prs-open.test.ts` (open on the way into review, push again on the way back) failed on
  the unfixed code every time and pass with the fix.
- **No test reads changed.** The reads right after `move` and `moveOn` in `story-prs-read.test.ts` are correct once the
  product doesn't miss the move, so no poll was added and no assertion changed.

## 2026-11-15 — BUG-23 review rulings (dev-lead)

- **`known` confirmed** as defense in depth: besides a story hidden by an unreadable owner copy, it also covers a scan
  that returns null.
- **The scanner fix is split out as BUG-24**: an empty or unparseable owner copy must never be treated as deleted at
  its owner; the watch confirms an unreadable card before publishing it; story checks keep their state; applying a stale
  copy (`copy-actions.ts`) writes the owner card atomically through the card lane.
- **The Windows merge-story e2e failure is split out as BUG-25** (CI run 43749728537): the Work list blanked during the
  merge and came back with its features collapsed.
- **`story-prs.ts` is at 300 lines**, so the next change there splits out `watchProject`.
- **Roadmap.** Added to ROADMAP.md: one shared card-file writer for every Featra write path, with a lint rule against
  a bare `writeFile` to `.featra/cards`; showing a card that is unreadable only for a moment as being written, not as a
  problem.

## 2026-11-15 — BUG-24 and BUG-25 build choices (story agent, for the Dev Lead to confirm)

- **BUG-25 root cause, from the trace of CI run 43749728537.** The websocket frames show the failed scan's problem:
  `git rev-parse failed: warning: unable to access '.git/config': Permission denied`. The merge was rewriting git's
  config on Windows; no worktree had vanished (a missing worktree folder never threw: `fromDisk` skips it, now with a
  test). The watch then blanked the list, and because the failed scan set the last scan to null it closed every git and
  `.featra` watcher. The rescan after they restarted reused the stale git state, so the merge's ref change was never
  heard: the card stayed In Review with its PR Open until the end. In the client, the blank list unmounted the features
  and `Feature`'s local `useState(false)` collapsed Shaping on its return, so the row wasn't in the page.
- **Which copy shows when the owner's file can't be read (BUG-24 AC1).** A read error other than "not there" is now a
  copy with no card, like a parse error, so an unreadable owner is never an orphan for `deletedAtOwner`. The card shows
  from the readable copy nearest the work (worktree, then feature branch, then main: `resolveCopies`' usual rank), with
  two problems: "Can't read <path> in <location>: <error>" and "<id> can't be read in its owner (<owner>); showing
  <location>." With no readable copy anywhere the card isn't shown, and the read problem is.
- **One more look before anyone hears (BUG-24 AC2, BUG-25 AC1).** A watch scan that throws, or reads a working-tree
  card it can't parse that the scan before it read fine, waits the settle delay (50 ms) and scans again; listeners hear
  only the second. A card broken the same way as last time is settled and isn't looked at twice again, so a really
  broken card costs one extra scan, not one per scan.
- **A failed scan keeps the last good list (BUG-25 AC1).** When the second try fails too, listeners get the last good
  scan and list with "Can't read the cards: <error>" added, and the watchers stay as that scan set them, so the next
  git event is heard. The watch's `scan()` for actions still answers null on a failure: an action must act on the cards
  as they are now, not on a kept list.
- **Copy apply (BUG-24 AC4).** Apply and discard run in the shared card lane; apply writes the owner with `writeAtomic`
  and refuses with "The owner's copy can't be read. Fix it first." when the owner's file can't be read, since writing
  over it would lose a write in progress.
- **Story checks (BUG-24 AC3)** needed no change of their own: with the scan fixed, a briefly unreadable card never
  reaches them. `story-prs.ts` wasn't touched, so `watchProject` wasn't split out; the BUG-23 `known` map stays.
- **A feature's open state (BUG-25 AC2)** is kept by the Work list, by feature ID, in a context (`open-features.tsx`),
  so a list update that blanks the list or a filter chip that remounts the epics leaves it as the user left it. It
  lasts for the session of that list only, like the filter and the docked pane: not persisted to `ui-state.json`, so
  no stale feature IDs build up there, and a project switch or restart starts with features closed as before.
- **Not changed, noted.** A git watcher that starts after a scan doesn't mark git as changed, so an event that lands
  in that gap still reuses the old git state. It mattered only because watchers were dropped on a failure, which no
  longer happens.
- **No ADR.** These are fixes within ADR 0002 and ADR 0016; nothing architectural changed.

## 2026-11-15 — BUG-24 and BUG-25 review rulings (dev-lead)

- The build choices are confirmed, with one change. The nearest readable copy is for display only: a card whose owner's copy can't be read is read-only (ownedIn gives no root) and is flagged ownerUnread. Observers (story PRs, story checks) keep its last real state. This keeps ADR 0002: writers and observers only ever act on the owner's copy.
- The watch also marks git changed when a git watcher first starts, which closes the gap that the build left open.
- The commit split is accepted: the watch retry serves both bugs, so the server half of BUG-25 shipped in the BUG-24 commit.
- No existing assertion was weakened.

## 2026-11-15 — BUG-26 build choices (story agent, for the Dev Lead to confirm)

- **What the spec waits for.** Not the cards folder alone: the story's card in the worktree, parsed, naming the
  story's branch. Start writes that card after `git worktree add` returns, so it shows the checkout is done and that
  Start's own write is over. A spec that edits the card on sight of the checked-out file could have Start write over
  its edit.
- **One helper for every spec.** `startedStory(dir)` in `apps/desktop/e2e/story-worktree.ts` holds the branch poll
  (same assertion, moved), the ID and folder, and the card wait, with a 30 s timeout. It replaces the copied block in
  nine specs: `ci-proven`, `abandon-story`, `merge-story`, `start-story`, `accept-story`, `local-checks`,
  `stop-resume-story`, `story-notice` and `story-pr`. `update-card` is left alone: it reads the worktree only after the
  app has shown the evidence written there.
- **No failing-first test.** The race is a timing window on Windows CI; a spec can't open it on demand and Electron
  e2e runs in CI only. The card's notes say so.
- **Product checked, no bug.** A scan during the checkout is likely: `git worktree add` writes
  `.git/worktrees/<name>/HEAD` before it checks out, and the watch fires on it. The half-made worktree already owns the
  card then, since `branchStateOf` falls back to the ID in a story branch's name (`itemIdOfBranch`). It is safe because
  every card writer shares one card lane (`services.ts`), and Start's `prepare` holds it across the worktree add and the
  card write (`story-spawn.ts`), so nothing writes into the half-made worktree, and queued actions rescan first. For one
  scan the card can show "isn't in its owner", "Can't read …" (owner unread, so actions refuse) or its pre-Start
  status. All cosmetic.
- **No ADR.** Test-only change.

## 2026-11-15 — BUG-26 review rulings (dev-lead)

- Build choices confirmed: one shared wait for the story worktree's card (it exists, parses and names the story's branch), not just for its folder, because Start writes the card last with writeAtomic.
- Product: no bug. Writes are safe because the shared card lane is held across the worktree add and the card write. The record of why is corrected.
- The wait condition has a fast unit test. The e2e race itself can't fail first on demand.
- No existing assertion was weakened; start-story's branch assertion was made stronger.

## 2026-11-16 — FEAT-8 Auto-merge shaping (user and dev-lead)

- A story merges into its feature branch on its own once it is Verified and Proven. A story with a criterion that has no linked test is never Proven, so it keeps the manual Merge button.
- An automatic merge doesn't wait for Accept. Accept still gates Done, not the merge.
- Auto-merge is on by default: in the app default, for new projects, and in this repo, whose `autoMerge: false` line goes. A project can turn it off under Workflow, next to Require acceptance.
- On a conflict, an automatic merge does what Merge does: nothing merges, the story returns to In Progress and its session gets the files.
- The Dev Lead that started the story hears about every automatic merge, both merged and not merged.
- A Hold toggle on a story keeps it from merging on its own. Merge still works on a held story.
- Dev-lead calls: stories under one feature merge one at a time; a story is checked when its evidence changes and once when the project opens; ADR 0034 ("only the user merges") is amended in STORY-59.
- Stories: STORY-59 Merge a proven story on its own; STORY-60 An automatic merge that fails; STORY-61 Hold a story back from auto-merge. STORY-60 and STORY-61 depend on STORY-59.

## 2026-11-16 — Design review of screenshots (user and dev-lead)

- The user asked that UI be checked for standard design and clean layout, not only copy and tests.
- Product: STORY-25 gains a criterion. Before a story moves to Acceptance, the reviewing agent checks its screenshots for layout and design and sends any findings to the story's session. Capture still needs no extra install (Electron's built-in Chromium) and spends no agent tokens; the review is agent work.
- Our own build: every story that adds or changes UI gets a visual review of CI screenshots before the user's Accept, alongside the code review.

## 2026-11-16 — STORY-59 build choices (story agent; confirmed by the Dev Lead)

Confirmed by dev-lead in review. The two points the story agent left open, a story whose session is running and the app
default turned on, are resolved by review fixes 1 and 3 below; the bullets say what is now built.

- **The rule is pure.** `mergesOnItsOwn(owned, config, writable, on, { head, feature })` in `work-format/src/auto-merge.ts`:
  the setting on, the owner copy readable (not `ownerUnread`, BUG-24), `mergeRefusal` null, every criterion proven at
  `head` (`provenAt`), and the feature active. Proven implies Verified. STORY-61's Hold has a marked place in it and isn't built.
- **The setting.** `autoMerge` defaults to true in `DEFAULT_CONFIG` and `DEFAULT_WORK_SETTINGS`. The server reads it as
  `readMcpEnabled` does: the project's own key, else the app default from settings.json, else on (`readAutoMerge`,
  `autoMergeOn`). It is read again just before each merge, so turning it off stops a story still waiting its turn. The
  label is "Auto-merge stories", under Progress and review right after Require acceptance.
- **When stories are looked at.** A server observer (`server/src/auto-merge.ts`) watches each allowed project with
  `watches.observe` and a pick of the stories that would merge, each with its worktree HEAD and its card's checked
  commit, plus the project's own `autoMerge`. It looks once when the project opens and again whenever that pick
  changes. Changing the project's setting re-checks at once. Saving the app's settings re-checks every watched project
  (fix 3), and a change to the project's chats re-checks it (fix 1).
- **Tried once per commit.** A story is tried once for each `head|checked` pair. A story whose session is running or queued is passed over without
  being recorded (fix 1). A merge that fails (uncommitted work, a GitHub refusal) is logged as "<id> didn't merge on its own: <reason>" and isn't tried again until
  its head or checked commit changes. Telling the Dev Lead and retrying are STORY-60's. The record is dropped when the
  project stops being watched, and for a story that reached its turn with the setting off.
- **One at a time per feature, outside the lane.** Merges queue in a promise line per project and feature branch, and
  call the same `merge()` Merge uses, which takes the card lane itself. Different features may merge at once, as manual
  merges may.
- **Merged by system.** The merge is Merge's own, so the card records `merged` by `system`, and nothing is accepted.
- **The Dev Lead's notice.** The lead is read before the merge ends the story session (its row's `story.parent`). The
  notice is outcome `merged` with the summary "<feature branch>, on its own." followed by anything the merge left
  behind. `tellLead` is moved out of `merge-request.ts` so both paths send notices the same way.
- **This repo's config.** `autoMerge: false` is gone from `.featra/config.yaml`. `uat` stays.
- **ADR 0034 amended:** the user merges, or auto-merge when it's on.

## 2026-11-16 — STORY-59 review rulings (dev-lead)

1. **A working session doesn't use up a try.** Auto-merge passes over a story whose session is running or queued (the
   check Merge makes, `sessionBusy`) without recording it, and looks again when that project's chat list changes, so
   the story merges once its session is idle. An attempt that finds the session working when its turn comes is dropped
   the same way.
2. **Proof must be for the commit that merges.** Each proven event records the commit its test passed on
   (`proven:<n>@<commit>`; local checks and CI reports both know it). Old events without a commit still parse and
   count for the Proven mark, but not for auto-merge. `mergesOnItsOwn` requires every criterion proven at the story
   branch's tip, the commit `merge()` merges. The Proven mark shown elsewhere keeps its meaning (any proof, of any
   commit); only auto-merge reads the commit.
3. **Turning the app default on starts merges.** The desktop tells the server when app settings are saved (host
   message `settings`), and the server re-checks every watched project (`recheck`).
4. **No duplicate tries.** An attempt runs only while it is still its story's latest try; a project removed and added
   back adopts the tries still queued or running instead of queuing them again, and an older look at a project gives
   way to a newer one. A rejection in a feature's line is logged, so it can't stall the merges after it. Tries of
   stories no longer picked are forgotten.
5. **Auto-merge skips stories whose feature is not active** (Cancelled, Done, or merged to main). Manual Merge is
   unchanged; whether it should refuse a story under a Cancelled feature is on the roadmap.

## 2026-11-16 — STORY-60 build choices (story agent; confirmed by the Dev Lead)

- **The refusal is on the card.** A new history field, `not-merged` (`HISTORY_FIELDS`), by `system`: from is the
  commit tried, to is the reason. Recording it on the card is what makes "not retried until the story changes" survive
  a restart, and what the card and session read to say why. Written in the card lane at the owner (`recordNotMerged`),
  never on a merged card.
- **What "the story changes" means.** The refusal stands until the checks settle on another commit (a new `checked:`
  event) or the story merges (`notMergedOf`). A move between stages doesn't clear it, which keeps STORY-59's rule
  that a move to Acceptance doesn't retry. Auto-merge skips a story whose standing refusal is for its current head.
- **Conflicts are recorded too.** AC3 names refusals that aren't conflicts, but a conflict also gets the record, so
  AC4's "card shows why" holds for it. It goes back to In Progress either way. (Review ruling 4: a conflict also
  names the feature tip.)
- **Races aren't refusals.** `MERGE_MESSAGES.working` and `merging` (the session started a turn, or a Merge runs) are
  passed over: no notice, no record, and the try is dropped so the story is looked at again (STORY-59 ruling 1).
  (Superseded by review ruling 1: by error kind, not copy.)
- **One path for any failure.** Whatever `merge()` throws goes to the Dev Lead as outcome `not merged`, with the
  summary "<feature branch>, on its own. <reason>", matching the merged notice. A failure reading the setting is only
  logged, as before. (Superseded by review ruling 1: only the story's own refusals.)
- **Where it shows.** The card view and the Work row carry `notMerged`; the card pane and the story's session show
  "Didn't merge on its own. <reason>" (`MERGE_COPY.notMerged`) as a status line, next to Merge, which stays offered.
- **Tests.** Auto-merge's server test world moved to `auto-merge-world.ts`, shared with `auto-merge-fails.test.ts`. The
  e2e setup (GitHub stand-in, a story proven in review) moved to `e2e/proven-story.ts`, shared by the STORY-59 and
  STORY-60 journeys.
- **ADR 0034 amended:** an automatic merge that fails.

## 2026-11-16 — STORY-60 review rulings (dev-lead)

1. **Only the story's own refusal is recorded and told.** A merge's error carries a kind (`StoryRefusal` with
   `kind`), never matched by its copy. Conflict, conflictUnknown, dirty, GitHub refusing the merge (`mergePr`'s
   `refused`), prClosed and noPr are the story's own at its commit: recorded and sent to the Dev Lead. Any other
   `ApiError` (not ready after a move while queued, merged by hand meanwhile, `failed` or `stale` when gh or CI can't
   be read, `targetBusy`, `merging`, `working`, a busy abandon) is treated like `working`: the try is forgotten and it
   is logged, with nothing recorded or told. Anything else thrown is a bug and is only logged. The copy-string skip
   list is gone.
2. **No false notice for a story already merged.** Ruling 1 covers it: a Merge by hand that finishes while the
   automatic one waits leaves `merged`, which isn't the story's refusal.
3. **Both races are tested:** a turn starting as the merge begins, and a Merge by hand running.
4. **A conflict names the feature tip.** Its record is `from: <head>@<feature tip>` (the tip as the scan read it).
   It stands only while both are unchanged; when either moves, auto-merge tries once more. Auto-merge's try key now
   includes the feature tip too.
5. **The docs say what happens without a record.** Nothing is recorded when the head is unknown or the write fails;
   that story is tried again after a restart. ADR 0034 says so, with the error-kind and conflict-tip rules.
6. **Copy unchanged.** No hint about Merge by hand is added to the not merged line.

## 2026-11-16 — STORY-61 build choices

Confirmed by the Dev Lead in review (rulings below); updated where a ruling changed them.

- **Held is history, not a field.** As Stopped is, Hold is the last `held` event in the card's history (`to: held`
  holds, `from: held, to: null` lets go), by `user`. Every turn of the toggle is in the history (AC1) and the card
  format gains no field. Turning it to the state it is already in writes nothing.
- **When Hold applies.** To a started story (its card owned by its own worktree, as merging needs) that isn't merged
  or Cancelled, in any stage, whose owner copy can be written, while the auto-merge setting in effect is on. Holding
  early (before review) is allowed. A story not started yet can't merge on its own, so it gets no toggle: showing Hold
  on every planned row was clutter (the Work list's column test caught it). Letting go is refused the same way, so the
  toggle shows exactly when it works. With
  auto-merge off the toggle and the Held mark are hidden: Hold means nothing then (AC1 "while auto-merge is on").
  The history is kept, so a story held before the setting was turned off is still held when it's turned on again.
- **The setting in effect reaches the scan.** The scanner reads the app default for `autoMerge` (`readAppAutoMerge`)
  and parses the project's config over it, so the scan's `config.autoMerge` is the setting in effect (project value,
  else app default, else on) for the Work list, the card view, Hold's refusal and auto-merge's pick. Saving app
  settings rescans an open project only when its setting in effect changed, and auto-merge looks again once any did, so
  the toggle appears or goes without a file change. Auto-merge's own check in a story's turn reads the same setting in
  effect (`readAutoMerge`).
- **The observer is unchanged.** `mergesOnItsOwn` returns false for a held story, so it drops out of auto-merge's pick
  and its try is forgotten. Let go, the write rescans and it is picked again: a story already Verified and Proven
  merges (AC3). A story held while an attempt is already in `merge()` is refused inside it, after the merge's own scan
  (in the card lane, locally): see the review rulings below.
- **Merge by hand ignores Hold** (AC2); `mergeRefusal` doesn't read it.
- **The toggle.** "Hold", a button with `aria-pressed`, beside Merge in the card pane and the Work row, filled when
  on, with "· Held" after it on a held story (AC4). No confirmation, like Stop; a refusal shows in one sentence
  beside it. Server method `story.hold { dir, id, held }`, written to the owner copy in the card lane.

## 2026-11-16 — STORY-61 review rulings (dev-lead)

- Build choices confirmed, except the merge already in flight.
- **A story held while its auto-merge waits never merges.** Auto-merge calls `merge(dir, id, { auto: true })`. That
  try refuses a held story after the merge's own scan: inside the card lane locally, so a Hold queued ahead of it
  wins. Merge by hand and `request_merge` pass no option and still ignore Hold. On GitHub the scan comes before the PR
  merge, outside the lane, so a Hold landing during GitHub's own calls isn't seen. That window is left, as holding the
  lane through network calls would stall every card write.
- **The refusal is a race, not the story's failure.** It throws `HeldRefusal` (an `ApiError` with `kind: "held"`): it
  is logged, not recorded on the card, and the Dev Lead isn't told. STORY-60's review fix gives merge errors a kind,
  and records and tells only the story's own refusals. `held` is outside that set: merged with STORY-60, `HeldRefusal`
  stays a plain `ApiError`, not a `StoryRefusal`, so auto-merge forgets the try and logs it, with no record and no
  notice (Dev Lead, on STORY-60's merge).
- **Tests.** A regression test holds the story while its merge waits on the lane behind an exclusive job. It failed
  before the fix: the held story merged. A second test lets a story go after a failed try at the same commits, and it
  merges.
- **Nits.**
  - A settings save rescans and re-checks only projects whose setting in effect changed.
  - The scan reads only the app default and parses the project's config over it, not a second time.
  - Hold's refusal for a story past its first stages whose card isn't in a worktree says "has no worktree".
  - The story-action class is shared and neutral (`story-action`, was `accept-story`).
  - The e2e's fixed 5 s wait stays: there is no deterministic signal (a held story is never picked, so auto-merge
    logs nothing).
  - `api.ts` and `services.ts` are under 300 lines: the project setup and roles methods moved to `api-project.ts` and
    `api-roles.ts`, `ServiceOptions` to `services-options.ts`, and the settings save to `settings-changes.ts`.

## 2026-11-16 — FEAT-8 design review fixes

- **Not-merged reason.** The server records GitHub's own reason, cleaned: `githubReason` (github-merge.ts) drops `gh`'s
  failure mark and its "Pull request <repo>#<n> is not mergeable:" prefix. `StoryRefusal` carries that `reason`, which
  auto-merge records and tells the Dev Lead. Merge by hand still says "Couldn't merge the PR: <reason>". The shown copy
  stays `MERGE_COPY.notMerged`, "Didn't merge on its own. <reason>": GitHub's specific reason is kept, not mapped to
  shorter words of our own, and the existing e2e and unit assertions on that copy stand unchanged.
- **Not-merged line.** One `NotMerged` component and `.not-merged` class (`--warn`) in the card pane and the session.
  In the session the reason comes first, then Merge, on the same left edge. No icon.
- **Hold.** Pressed is a tint (accent at 12% via `color-mix`, accent border and text), not a solid fill. The "· Held"
  mark is on the Work row only, as STORY-61 asks; no e2e asserted it in the pane.
- **Work row.** A story's session, actions and marks sit in one `.story-meta` line that never wraps, spaced by one
  8 px gap; chips inside an action container add no margin. The shared name column is `minmax(260px, 2.2fr)` for
  feature and story rows alike.
- **Merged state.** The card pane says "Merged into <feature branch>." (`mergedInto` on the card view, from the
  card's `merged` history event). After Featra merges a PR on GitHub, story-merge asks the PR poller to read the
  project's PRs again (`onGithubMerge`), so the PR chip shows Merged at once instead of "Open" until the next poll.
  That was stale data: a regression test failed before the fix.
- **Action rows.** `.draft-actions` and `.story-action` align items to the center, so chips sit level with full-size
  buttons.

## 2026-11-16 — STORY-62 layout pass (dev-lead ruling: 1280×800, fewer columns with the pane open)

- **Layout pass before Acceptance.** FEAT-8 gets a layout pass on the Work list and the card pane before it goes to
  the user for Acceptance. (by: user)
- **1280×800 is the size.** Everything must look right at a 1280×800 window. (by: user)
- **Fewer columns with the pane open.** With the card pane open, the Work list shows fewer columns, dropping the less
  important ones (Progress, Tasks, Scope), so nothing wraps or clips. The pane stays docked. Below 1280 wide nothing
  wraps or clips either: more columns drop. (by: user)
- **The column rule** (`packages/client/src/work-columns.ts`). Name and Status always show. With the pane open, Tasks
  and Scope (a story's Tasks and PR) are hidden. Any column that doesn't fit the list's measured width is hidden too,
  least important first: Tasks, then Scope, then Progress. Each column has a fixed track (Status 116, Progress 184,
  Tasks 64, Scope 176 px), and the name column keeps 300 px before one drops. At 1280×800 that means every column
  with the pane closed, and name and Status alone beside the open pane (the list is about 605 px wide there).
- **One grid.** The list sets one `--work-grid` template from the columns shown, which every feature, story and
  header row uses, so feature and story columns line up. The name column is `minmax(0, 1fr)`. No value wraps in its
  cell; text that is still too long ends in an ellipsis, and the agent and model in a story's line give way first.
- **A story's name cell.** Its title on one line, and under it, on the title's left edge, one 20 px line of its
  session, actions and marks. While the PR column is hidden, the PR chip joins that line, so the row still shows it.
- **Toolbar.** Under the List/Board switch, one row holds the filter chips and New bug at its end. Both are 24 px
  tall. The chips never wrap: a list too narrow for them scrolls the chips. New bug's form opens on its own row below.
- **Card pane.** Status and Parent are property rows: a name column, and a compact 28 px dropdown that shows only the
  value. Its accessible name is still "Status: <value>", so existing tests stand. Read-only, the value sits where the
  dropdown's text would. The evidence marks keep each mark whole (12 px gap). Every action button in a row is 28 px,
  and the chips there look like the row's buttons: neutral, with Hold's accent tint kept while it is on. The session
  line keeps its small Session chip. The body has 16 px padding and 24 px between sections; the head's items are
  12 px apart, and its notices use the pane's 12 px text.
- **Screens at 1280×800.** `atReviewSize` (`apps/desktop/e2e/ux-shot.ts`) sizes the window's content to 1280×800.
  The journeys that take review screens call it right after launch (the auto-merge world in `proven-story.ts`, and
  `hold-story.spec.ts`), as do the two journeys that read the Tasks and Scope cells (`update-card.spec.ts`,
  `progress-breakdown.spec.ts`), since a smaller CI screen now drops those columns. `launch()` itself doesn't resize,
  because the window-state and tray journeys depend on the window's own size and visibility. No existing assertion
  changed.
- **Narrower than the review size** (CI fix, first run). Only the agent and model's name in a story's line gives way;
  its Session and Stop chips, the actions and the marks never shrink or clip, because a clipped control can't be
  clicked (the first CI run caught Session covered by its own ellipsized box). In a list so narrow that the line still
  doesn't fit after every column has dropped and the name has given way, the line wraps under itself rather than
  hide an action. At 1280×800 it stays on one line. The Progress cell is a flex box so its bar (down to 24 px) gives
  way to the label, and its track grew from 168 to 184 px: the second CI run showed "0 of 2 stories done" in Linux's
  wider font needs 172 px with the bar at its old 40 px minimum, and longer counts need more.
- **Polish before merge (PR #67).** Three items from review at 1280×800:
  - _The name column with the pane open._ The list is about 605 px wide there. A story's busiest line (agent and
    model, Session, Merge, Hold, the PR) needs about 350 px of the name column, so a 184 px Progress (Criteria) column
    can't fit without wrapping that line, and capping the name column would only move the empty space. Instead, while
    the Progress column is hidden, a feature's progress joins the end of its name cell (up to 220 px, the bar giving
    way first), as a story's PR joins its line of marks. Stories have no such move: their line already fills the cell.
  - _Didn't merge on its own._ It is a warning, not an error: the warn colour, a warning icon, a 10% warn wash and a
    2 px warn rule on its left edge. One component, so the card pane and the session look the same. Its old colour
    lost to the pane's grey `.meta` rule; it no longer carries `meta`.
  - _One action button._ Story rows' chips (Session, Merge, Hold, Start, Accept) and the card's buttons are one
    family: a light face (`--menu`) with a hairline border, 20 px in rows and lines of text, 28 px in a card's action
    rows. Hold on keeps the accent's pressed state. A primary button (Approve, Start a feature) keeps its fill.

## 2026-11-17 — BUG-28 fix

- **Measured first.** The server suite, 3 workers, on this PC under its usual load (about 150 to 400 MB of memory
  free, up to 60k page faults a second): 13 of 1089 tests failed in 1334 s, a different set from the user's four
  failed commits. One test alone ("is noticed by the PR poller") is about 100 git and `gh` starts, 12 s of serial
  process time and no sleeps. Under load single git calls took 34 to 77 s (`symbolic-ref` 77 s, `push` 50 s), all
  processes at once: the PC stalls, not one call.
- **Cause 1: fixed deadlines in the tests.** `until` (5 s), `next` (2 s), `GIT_ASKED_MS` and `FIRST_ANSWER_MS`
  (20 s), literal 5 to 60 s deadlines, 10 s poll loops, and per-describe time limits of 30 and 60 s were all shorter
  than one stall. Fix: the wait helpers wait on the condition with no deadline of their own; a deadline stays only
  where a criterion promises a time (STORY-3's 1 s push) or a quiet check waits to see nothing happen. The client's
  Testing Library waits (`waitFor`, `findBy*`) gave up after a fixed 1 s; its setup file now gives them the hang guard.
- **The hang guard.** `tooling/hang-guard.ts` sets one time limit for every test, hook, `expect.poll` and Testing
  Library wait, read from `FEATRA_HANG_GUARD_MS` there and nowhere else. Code that needs the number reads it with
  vitest's `inject("hangGuardMs")`, which the same settings provide (the server's `TEST_PROCESS_LIMIT_MS`, the
  client's setup file), since the packages' tsconfigs can't import from `tooling/`. Each project's config spreads it
  into `test`, since vitest gives projects neither the root config's limits nor `--hookTimeout` from the command
  line (tried: hooks still stopped at the default 10 s). It replaces `--testTimeout=30000` in `test:unit`, the
  server's `hookTimeout`, the mcp `testTimeout` and about 90 per-test overrides.
  - 120 s by default, so a focused run reports a red or hung test soon (review: 900 s everywhere made a TDD run wait
    15 minutes).
  - 900 s from the pre-commit hook, for a loaded PC. Evidence: one git call took 77 s and the slowest test, which only
    starts git and `gh`, took 341 s in the stress runs below; 900 s is over twice that.
  - 300 s in CI. The Gate job's own limit went from 15 to 30 minutes: at 15 it equalled a 900 s guard, so a hang would
    have killed the job with no test named and no JUnit report uploaded.
  - An unreadable value throws rather than falling back. `hang-guard.test.ts` checks the default, the settings, that
    every project spreads them, and that CI's value sits well inside the Gate's limit.
- **Cause 2: the product's 15 s `gh` limit fired on the fake.** Under load the fake `gh` (cmd.exe and node) started
  late, `runGh` killed it, and the product took the "GitHub can't be read" path: "STORY-1 has no PR" in place of the
  conflict the test was about. `createServices` and the GitHub deps take `ghTimeoutMs` (15 s by default, unchanged
  for the app); the tests pass `FAKE_GH_TIMEOUT_MS = 0`, no limit. Regression test (`story-prs-gh-limit.test.ts`):
  a 500 ms limit kills a fake that takes 3 s, and with no limit the same fake is read. It proves the limit reaches
  the PR reads without the 15.5 s sleep the first version took, and was red with the limit not passed through. The
  check commands the checks and feature-end tests start had a fixed 30 s kill too; they now get the hang guard.
  The wait scan now also fails on any test call that reaches `gh` without a limit (review: `check-settings`,
  `ci-report`, `gh-run` and `story-prs-open` still had the 15 s kill; the scan was red on them first).
- **Cause 3: a card-only commit ran the whole gate.** The hook runs `pnpm check:content` (format check and the
  work-format tests, which validate every card in the repo) when every change, staged, unstaged or untracked, is
  under `.featra/` or is Markdown at the root or in `docs/`. Markdown in a package runs the whole gate. ADR 0014
  amended. From the review:
  - Renames are read as a delete and an add (`--no-renames`), so `git mv` of code into `.featra/` runs the whole gate;
    before, git listed only the new path.
  - Paths are read unquoted (`core.quotePath=false`), so a card or doc with an accent in its name isn't taken for
    code.
  - An untracked file counts only if a test or build could load it: by type (ts, tsx, js, mjs, cjs, mts, cts, json,
    yaml, yml, css, html) or by being in `packages/`, `apps/` or `tooling/`. A screenshot left at the root no longer
    forces the whole gate.
  - Hook tests cover each of these and a deleted code file. They were red with the old hook, except the delete, which
    already ran the whole gate.
- **Guard.** `tooling/test/wait-scan.ts` reads each unit test's code (strings and comments blanked) and finds:
  - a deadline on `until`, `next`, `eventually`, `waitFor` or `vi.waitFor`/`waitUntil`, as a number, `5 * 1000`,
    `1e4` or a named constant;
  - a `timeout:` option on any line, so a multi-line `expect.poll`, `waitFor` or `findBy*` options object counts;
  - a `Date.now() + N` deadline and a per-test or per-hook limit;
  - a sleep, including `setTimeout(() => r(), N)`, followed by a check after blank or comment lines;
  - a call that reaches `gh` with the product's limit.

  Each allowed wait is pinned to its exact line and how many times that line appears, with its reason. A stale entry
  fails. `test-waits.test.ts` tests both what the scan finds and what it passes (`until(() => rows.slice(0, 100))`,
  a test name with "(AC6, AC7)" in it).

- **Kept.** The tooling `run()` helper keeps its 120 s kill: `spawnSync` blocks the event loop, so vitest's own
  limit can't end a hung child. The Electron e2e suite (CI only) keeps its waits. The mcp package keeps its own
  three-line `until`: its tsconfig keeps its files inside the package, so it can't import the server's. The three
  `eventually` copies in the story-stop tests are gone: the server's `until` takes an async condition.
- **Stress result.** The same server suite, 3 workers, three runs back to back under the same load: 0 of 1089
  failed in 2860 s, 1 of 1089 in 3618 s (`gh-run.test.ts`, the 15 s kill above, fixed after), 0 of 1089 in 2015 s.
  Before: 13 failed in 1334 s. The runs are slower because no test now ends early on a deadline; the slowest test took
  341 s, all git and `gh` starts. Fewer starts per test is on the roadmap.
  After the review fixes, under the same load with the hook's 900 s guard: the server suite, 0 of 1090 failed in
  1756 s (slowest test 155 s); the client suite, 0 of 661 failed in 122 s.

## 2026-11-17 — Installers (user)

- Featra ships installers for Windows, macOS and Linux, published to GitHub Releases. Today it runs only from source (`pnpm start`).
- The first release is unsigned. Testers click through one warning: SmartScreen on Windows, right-click then Open on macOS. Signing and notarization go on the "Before public release" list.
- This is the next feature after FEAT-8. macOS joins CI first, because Featra has never run there. Then the packaging and the release workflow.
- Features have no stored Acceptance status. Whether a feature is waiting on the user's Accept is computed (roadmap: an "Awaiting your Accept" mark on the Work row and in the Inbox).

Note added 2026-11-18: "right-click then Open" no longer opens an unsigned app on macOS 15 and later. Testers open it from System Settings, Privacy & Security, then Open Anyway (see the 2026-11-18 installers shaping entry).

## 2026-11-18 — BUG-30 fix

- **The problem.** A timed-out e2e test printed only "Test timeout of 60000ms exceeded". The app's trace was saved by
  each spec's `app.close()` in `try`, so a test that failed or timed out never reached it and kept nothing. A unit
  test the hang guard stopped said only how long it ran.
- **One place, not 45 specs.** Every e2e spec imports `test` and `expect` from `e2e/fixtures.ts` (a mechanical
  import change). Its auto fixture closes, after the test, every app the test left running. Each launch wraps the
  app's `close` to first save a screenshot of each visible window and the app's trace (DOM snapshots and screencast)
  to the test's output folder. Playwright gives fixture teardown its own time after a timeout, so this runs after a
  timed-out test too. A spec's own `close` and the fixture share that one path (`e2e/evidence.ts`). A screenshot from
  a passing test's own `close` is written only if the test then fails. An app that won't close in 15 s is killed, on
  Windows with its process tree. `e2e-harness.test.ts` checks every spec uses the fixture. Rejected: an `afterEach` per spec (45 edits), and
  Playwright's `trace` option (it records browser contexts, not an Electron app).
- **The log names the step.** A reporter (`e2e/stuck-step-reporter.ts`) runs beside the list reporter. For each
  failed test it prints the step it was still waiting in, or else the last step that failed. Playwright titles an
  action's step by the action alone ("Click"), so the spec's code line is printed with it, as the whole statement when
  it spans several lines, and that names the locator. Then come the step's error and the files kept. Hooks and
  fixtures are never blamed, since they run after the test stopped, and neither is a failed step whose error the test
  caught. Chosen
  over an `afterEach` printing `testInfo.errors`: after a timeout those hold only the timeout message, not the step.
- **A stopped unit test says what it waited for.** `tooling/waits.ts` is one registry of open waits: `until`
  (formerly copied in the server and mcp tests), `waitingFor` (any promise, with a name), the WebSocket client's
  `next`, `expect.poll` (wrapped in the hang guard's setup file) and the client's Testing Library waits and user-event
  actions (through its `asyncWrapper`). Each notes what it waits for and the test line that asked. When a test fails
  with waits still open, the setup file adds an error listing them and stops each `until`, after the test, so a
  wait in a `beforeEach` or `beforeAll` hook is not listed. `HANG_GUARD` now carries
  that setup file, so every project gets it with the time limit it already spreads. `vi.waitFor` is left out: it gives
  up after 1 s on its own and names its own failure.
- **`@featra/tooling` is a workspace package.** It exports `./waits`, and server, client and mcp take it as a dev
  dependency, so their tests import one `until` rather than copies. This lifts BUG-28's "can't import from `tooling/`"
  for test code only, without widening any `rootDir`.
- **Proof.** Real-code tests run a fixture suite that hangs (`tooling/test/hang-fixture`, `apps/desktop/test/stuck-fixture`)
  under the real hang guard and the real reporter and read their output. The e2e side was proved in CI with a probe
  spec that timed out on a missing locator; it was reverted (see the PR). `e2e/evidence-run.spec.ts` now runs such a
  test for real in every e2e run, through the suite's fixtures and reporter, and checks the files it kept.
- No ADR: this changes the test harness only, within ADR 0013's rules.

## 2026-11-18 — Installers shaping (user)

- A new epic, EPIC-4 Distribution, holds FEAT-19 Installers.
- Packager: electron-builder, packaging the existing Vite build from a staged app folder (ADR 0040).
- Formats: Windows x64 NSIS per-user installer, macOS universal DMG plus zip, Linux x64 AppImage. deb, rpm and arm64 go on the roadmap.
- Versions: SemVer from 0.1.0. 0.x releases are pre-releases.
- Release: pushing a `vX.Y.Z` tag publishes the release once every platform's smoke test passes. A manual run is a dry run that publishes nothing.
- CI: package jobs run on every PR and upload their installers, but aren't required at first. "E2E (macOS)" becomes a required check; the user sets it in branch protection.
- macOS first launch: the docs say System Settings, Privacy & Security, then Open Anyway. The app is ad-hoc signed so Apple silicon runs it.
- The packaged app reads the login shell's PATH at startup, so it finds `git`, `gh` and `claude` when opened from Finder or a desktop menu.
- Stories: STORY-63 Featra runs and is tested on macOS; STORY-64 Install Featra from an installer; STORY-65 Download Featra from a release. Each depends on the one before it.

## 2026-11-18 — STORY-63: Featra on macOS (dev)

- **E2E (macOS)** runs the whole e2e suite on `macos-15` (Apple silicon) on every PR and push to main, with the same
  setup and uploads as Windows and Ubuntu: `test-report-e2e-macos`, `e2e-macos-traces` and `ux-screens-macos`.
- **Each e2e job uploads its own JUnit report** (`FEATRA_JUNIT` → `test-report/e2e-<os>.xml`, artifact
  `test-report-e2e-<os>`). The default `testReportArtifact` changes from `test-report-unit` to `test-report-*`, so a
  test that fails on one platform keeps its criterion from being Proven. Changed expectations: `card.test.ts`'s
  default config, and `soak-plan.test.ts`'s rejected platform (`macos` is now valid, so `freebsd` stands in).
- **The harness test is renamed** "uploads the failed tests' files from every e2e job in CI" and covers all three
  jobs; BUG-30's criterion link follows the new name.
- **Bug found: the app was named `@featra/desktop`.** Run from source, Electron names the app after the package, so
  the macOS app menu read "About @featra/desktop" and "Quit @featra/desktop". `nameApp` (`app-name.ts`) names it
  Featra before `ready` on every platform and keeps the userData folder where it was, so existing profiles
  (`%APPDATA%\@featra\desktop`) aren't lost. Where the installed app keeps its data is STORY-64's call. The bold
  title in the menu bar of a source run comes from Electron's own bundle and still says Electron; the installer
  names the bundle.
- **The Dock in tests.** Playwright can't click the Dock or the traffic lights, so `clickDock` emits Electron's
  `activate` event in main, which Featra's own handler takes, and the red traffic light is `BrowserWindow.close()`
  (`closeFromOs`). Whether Featra is really frontmost is read with `lsappinfo`, which needs no Accessibility grant.
- **macOS has no tray icon and no "still running" notice**: a closed app staying in the Dock is the norm. tray.spec's
  tray-only tests skip on macOS and say so; `mac.spec.ts` covers the app menu, the absent tray icon, closing to the
  Dock and reopening from it, and Quit. The tests shared with the tray (close, second launch, Exit) run on macOS
  through `clickCloseButton`, `showFromTrayOrDock` and `CLOSE_NOTICES`.
- **e2e presses each platform's own shortcut**: `e2e/keys.ts` turns the menu's label (`shortcutLabel`, now exported
  as `@featra/client/shortcuts`) into Playwright keys, so ⌘N on macOS and Ctrl+N elsewhere, and a unit test proves
  every pressed shortcut is matched by the app's own `matchShortcut`.
- **The CI Mac's screen is shorter than 800 px**, and macOS shrinks a window to fit its screen, so the layout journeys
  couldn't size the window to 1280×800 (they got 1280×684). Under e2e only, the window is created with
  `enableLargerThanScreen`, which fakes a big enough screen; the app itself keeps macOS's limit.
- **macOS's temp folder is a link** (`/var` → `/private/var`). The stand-in `claude` now goes on the PATH by its real
  path, so the path the app reports is the one the test expects, as with Windows' 8.3 short names.
- **The contrast check's icon guard** expects 3 icons on macOS, not 4: the traffic lights are native, not the page's.
- **Bug found: on macOS the Close button's Quit didn't quit.** `window-all-closed` skipped `app.quit()` on macOS
  (its custom of staying open with no window), so with Quit chosen, closing the window left Featra in the Dock with
  nothing to show. Close only reaches `window-all-closed` when it doesn't hide, that is when the user chose Quit, so
  the lifecycle's `allWindowsClosed` now quits on every platform. A unit test proves it per platform; settings.spec's
  AC6 journey proves it on the Mac job.
- **The app menu's Quit can't be clicked from main on macOS.** `MenuItem.click()` leaves a native role to the OS and
  does nothing, so mac.spec sends Quit's own selector (`terminate:`), as the menu bar does.
- **settings.spec's project override read the file too soon.** The page shows an override at once and writes it after
  (ProjectPage's `set`), so the test's single read raced the write. It failed on Ubuntu at 1569d64 and on Windows at
  c993c0c, so it is not macOS's; the same check now waits for the file.
- **Bug found: a settings save could be lost on Windows (BUG-33).** The JSON stores (`settings.json`, `ui-state.json`, saved
  chats) save through a temp file and a rename, and Windows refuses that rename with EPERM while another program reads
  the file. Nothing tried again, so Settings showed "Minimize to tray" while the file kept "quit" (E2E (Windows) at
  432a5ea, settings.spec's AC6 polling the file). `createJsonStore` now retries a busy rename with BUG-16's
  `retryBusy`, as card writes already do. `json-store-busy.test.ts` failed first: once with a stand-in rename, and once
  with EPERM from a real reader holding the file on Windows. The save failure isn't shown on the page; that's left as
  it was.
- **Open finding, not from this story: Approve on a draft once did nothing.** On the macOS job at 1569d64,
  auto-merge-fails.spec's first step clicked Approve; the trace shows the buttons busy, then enabled again, with no
  error shown, the card still Draft and its files uncommitted. The two other specs that use the same helper passed in
  that job, and it passed on the next run. Without the app's log the cause isn't known. The user filed it as BUG-31
  (Approve on a draft feature sometimes does nothing), with BUG-32 (Settings shows a value that wasn't saved) for the
  unshown save failure above.
- **macOS focus checks start with Finder in front.** `busyUserInFront` did nothing on macOS, and a hidden Featra stays
  the active app, so `windowInForeground` passed without Featra coming forward. It now puts Finder in front first (`open -a`,
  no Automation permission). A Dock click or opening the app again makes macOS activate Featra before Featra hears of it;
  the harness fakes that activation, as it fakes Windows' foreground grant, and Featra's handler must show and focus
  the window.
- **The userData folder is proved in the real app.** app-name.spec launches without a test folder, with the home faked
  (CFFIXED_USER_HOME on macOS, XDG_CONFIG_HOME on Linux), and checks the profile is in `@featra/desktop`. Skipped on
  Windows, where Electron reads AppData from the shell, not the environment, so it can't be faked.
- No ADR: CI and the test harness only, within ADR 0009 and ADR 0013; `nameApp` and the Quit fix are small bug fixes.

## 2026-11-18 — BUG-31 fix

- **The cause, server side.** `git status` takes `.git/index.lock` for a moment to refresh the index. A `git add` or
  `git commit` that runs then fails at once with "Unable to create '.../index.lock': File exists". Every e2e spec that
  failed polls `git status --porcelain` right after Approve; `approve-reject.spec`, which polls `git rev-list`, never
  failed. A scratch loop of `git status` beside add and commit failed 16 of 60 commits the same way. So Approve's
  `git add` failed, and its restore then ran `git reset` against the same lock and failed too.
- **The cause, client side.** Approve writes the approved feature before it commits, so the card watch pushes a card
  that is not a draft and CardPane unmounts DraftReview. The restore puts the draft back and DraftReview mounts again,
  fresh: not busy, no error. The failure was lost, so the click "did nothing".
- **Fix.** Approve's git commands wait for a held lock (`runGitPatiently` in `git-run.ts`: up to six tries, 50 ms to
  1.6 s apart). A held lock is git's exit 128 with a quoted `.lock` file on stderr's first line, matched without words
  because git's messages are translated, and only the first line so a hook's own lock error doesn't rerun the hooks.
  The restore leaves the index alone only when `git add` was locked out: an add that fails on an ignored path has
  staged the rest. A failed approve is logged to the app log with git's own words; when git was only busy, the pane
  says so in one line. CardPane now holds Approve's and Reject's busy state and error (`useAction`), so they outlive
  the buttons, shows the error outside the draft-only block, puts focus on Reject or the error, and clears it on an
  edit or Send back.
- **Known limit.** Closing or switching cards while Approve runs drops its result on the client (the pane holding it
  is gone); the server still finishes the approve and logs a failure.
- **Diagnosis next time.** The e2e fixture keeps each launch's `logs/main.log` beside BUG-30's screenshot and trace
  (`electron-<n>-logs/`), and docs/testing.md says so.
- **Proof.** `draft-review-locked.test.ts` holds the real index lock while real Approve runs: it commits once the lock
  is freed, and fails with git's words, restored and logged, when it isn't. `draft-review-race.test.tsx` pushes the
  not-a-draft card and the draft back while Approve runs. All four failed before the fix. After review:
  `git-run-patient.test.ts` covers when git is tried again (a German lock message included), and an ignored story path
  proves the restore unstages what a failed add staged.
- No ADR: a retry inside one module and state lifted one component up.

## 2026-11-18 — STORY-64: installers from `pnpm package` (dev)

- **Package layout.** `pnpm package` stages an app folder (`apps/desktop/out/app`): Vite's `dist/`, the client's
  build in `client/`, the assets, and a `package.json` named `featra`, product name Featra, with no dependencies.
  electron-builder 26 packages it as it is (`asar: false`, no rebuild, no install) into `apps/desktop/out/installers`.
  No asar because the server and MCP run from `dist/` as their own processes and the SDK is imported from
  `node_modules`; the archive would hold only the client. ADR 0040 amended.
- **The Agent SDK is copied, not installed.** `packaging/modules.ts` copies it and its run-time needs (dependencies and
  peers) from the workspace's installed packages, as Node resolves them, so the lockfile's versions ship with no
  network install. Its optional dependencies are skipped: they are Claude Code's per-platform binaries (the Windows one
  is 342 MB), and Featra runs the user's `claude`. Vite keeps the SDK external through the same list
  (`packaging/runtime-packages.ts`).
- **Installer names.** `Featra-<version>-x64-setup.exe`, `Featra-<version>-universal.dmg` and `.zip`,
  `Featra-<version>-x64.AppImage` (`installerFiles` in `packaging/config.ts`, which the config's artifact names, the
  smoke test and the CI uploads are checked against).
- **Where the installed app keeps its data: a `Featra` folder** (`%APPDATA%\Featra`, `~/Library/Application
  Support/Featra`, `~/.config/Featra`), from the staged package's product name. A source run keeps `@featra/desktop`
  (STORY-63), so neither changes the other's projects or settings. Moving data between them is not offered.
- **One Featra at a time, installed or from source** (the user's call, PR #74 review). One instance holds many
  projects, so a second launch of either brings the running one forward. Electron's single-instance lock is taken in
  the userData folder current when it is asked for, so both apps ask for it in `<appData>/Featra`, then go back to
  their own folder (`instance-lock.ts`). A profile named with `FEATRA_USER_DATA_DIR` (tests, a second profile) keeps
  its own lock. A unit test proves both apps meet at one lock; the smoke test starts Featra from source while the
  installed one runs and sees it exit.
- **The login shell's PATH.** Installed on macOS and Linux only, main runs `$SHELL -i -l -c` (else the account's
  shell, else zsh on macOS and sh on Linux) and reads the PATH it prints between markers, so profile noise doesn't
  matter. The command is shell-neutral: the login shell runs `/bin/sh -c 'printf ...'` with one single-quoted
  argument, which sh, bash, zsh, fish, tcsh and nushell all parse alike; csh and tcsh get `-c` alone, since they take
  `-l` only on its own. The login PATH goes first, then the PATH the app started with. If the shell fails, prints no
  PATH or takes over 5 s, the started PATH is kept with the usual folders added: `/opt/homebrew/bin` (macOS),
  `/usr/local/bin`, `~/.local/bin`, and on Linux Homebrew's, `~/.npm-global/bin` and `/snap/bin`. Windows apps get the
  user's PATH already. The log says which happened.
- **The shell can't hold up the start.** It runs in its own process group; the PATH is taken as soon as it is
  printed, and at 5 s the group is killed with SIGKILL, since an interactive shell ignores SIGTERM and a background job
  a profile starts keeps the output open (review B1; both have real-shell regression tests). The window opens while
  the PATH is read; only the server, and so the agents, wait for it (`startAfter`). Gate installs zsh, fish, tcsh and
  csh so each shell's test runs.
- **Smoke test, CI only.** `apps/desktop/e2e/installed` (Playwright, `pnpm test:installed`) installs as a tester would:
  NSIS silently, then the Start menu shortcut's target; Featra.app copied out of the DMG; the AppImage copied and run
  with `APPIMAGE_EXTRACT_AND_RUN=1`. It launches the installed executable, and checks project, server, chat with the
  MCP, the bundled SDK reading a chat back, the login-shell PATH, name, data folder and icons, and on macOS both
  architectures (Intel under Rosetta) and the ad-hoc signature. e2e's launcher takes the executable
  (`launchExecutable`), so the smoke test uses the same evidence and fakes as the e2e suite.
- **Package jobs** `Package (Windows|Ubuntu|macOS)` run on every PR, upload `installer-<platform>` and
  `test-report-package-<platform>`, and are not required checks.
- **electron-builder runs in the staged folder** (`projectDir: out/app`). From `apps/desktop` it collected the
  workspace's dependencies itself, the SDK's per-platform Claude Code binaries among them, and the universal Mac build
  refused them. The smoke test checks the staged `node_modules` holds the SDK and none of them.
- **PR builds are ad-hoc signed too.** electron-builder skips signing a pull request's build unless
  `CSC_FOR_PULL_REQUEST` is set; the macOS package job sets it, since the ad-hoc signature needs no secret and testers
  try PR builds on Apple silicon.
- **Agent SDK bundled under Anthropic's terms, as T3 Code** (the user's call). The installed app carries
  `THIRD-PARTY-NOTICES.md`, generated from the staged `node_modules` (`packaging/notices.ts`), each package with its
  licence; the SDK's entry reads "© Anthropic PBC. All rights reserved. Use is subject to Anthropic's Commercial Terms
  of Service" with the terms' link. The repo keeps the same file (`apps/desktop/THIRD-PARTY-NOTICES.md`, rewritten by
  `node packaging/notices.ts`), and a test holds it equal to staging's and checks every staged package is in it.
  Featra's own LICENSE is staged too, and the staged package.json's licence is `SEE LICENSE IN LICENSE and
  THIRD-PARTY-NOTICES.md`, not MIT for the whole app. A direct stream-json `claude` driver is the fallback if Anthropic
  objects.
- **The shipped node_modules is trimmed**: type declarations, source maps, readmes, changelogs and test folders are
  left out (a file a package names as its licence stays). A test runs the staged SDK's `query` with a stand-in `claude`
  and sees it started, without the SDK looking for its own Claude Code binary.
- **One app id** (`APP_ID` in `app-name.ts`), used by the installers and the Windows AppUserModelID.
- `electron-builder` pulls in `electron-winstaller` (Squirrel.Windows); its build script is denied in
  `pnpm-workspace.yaml`, since Featra ships NSIS.

## 2026-11-18 — STORY-65: releases from a version tag (dev)

- **`package.yml` is a reusable workflow** holding STORY-64's three package jobs, moved from `ci.yml` unchanged. CI
  calls it as the `Installers` job, so its checks are now "Installers / Package (Windows|Ubuntu|macOS)"; they are still
  not required. `release.yml` calls the same file, so a release builds and smoke-tests what every PR does.
- **`release.yml`: Plan, Installers, Notes and checksums, Publish.** Plan (`tooling/release/plan.ts`) fails a tag that
  doesn't match `apps/desktop/package.json`, naming both versions, before anything is built. Publish
  (`tooling/release/publish.ts`) needs every job, runs only on a pushed tag, and alone has `contents: write`. It runs
  `gh release create --verify-tag --draft` with every file, then `gh release edit --draft=false`, with `--prerelease`
  for 0.x or a pre-release part, else `--latest`, so a failed upload never leaves a public release with files missing.
  A re-run finishes a draft (`gh release upload --clobber`, then publishes); a published release fails the job,
  unchanged. Before that it checks `git ls-remote` says the tag still names `GITHUB_SHA`. Its checkout keeps no
  credentials (`persist-credentials: false`).
- **The release's package checks are "Release installers / Package (…)"**, apart from CI's "Installers / …", since a PR
  that changes the release runs both. Installer uploads use `overwrite: true`, so re-running a failed package job can
  upload again.
- **The previous release** is the highest `v*` tag merged into the commit being released (`git tag --merged HEAD`), so
  a tag on an unmerged branch doesn't hide changes.
- **A full release's notes list the changes since the previous full release (the user's call, 2026-11-19).** For a
  version with no pre-release part (`v1.0.0`, `v0.2.0`), tags with one (`v1.0.0-rc.1`) don't count as the previous
  release, so `v1.0.0` after `v0.9.0` and `v1.0.0-rc.1` lists everything since `v0.9.0`. A pre-release's notes list
  the changes since the previous tag of any kind (`v1.0.0-rc.2` after `v1.0.0-rc.1`). "Full" means no SemVer
  pre-release part; it is not GitHub's pre-release flag, which every 0.x release also carries.
- **Pre-release tags are allowed** (`v0.1.0-rc.1`): the version is SemVer, and a release candidate lets the
  pipeline be tested without spending a version.
- **The app's version may be any SemVer version, release candidates included (the user's call, 2026-11-19).** STORY-64's
  installer-name test asserted a plain `X.Y.Z`, which blocked bumping to `0.1.0-rc.1`. It now checks the version with
  the release tooling's own parser (`parseVersion`), so it is still strict for anything that isn't SemVer, and a test
  checks the installers are named with an rc's full version (`Featra-0.1.0-rc.1-x64-setup.exe`). Reason: the first
  release is an rc, to test the pipeline end to end without spending 0.1.0.
- **Notes from merge commits** since the highest earlier release tag (`tooling/release/notes.ts`), not the GitHub API,
  so dry runs write them too and they're tested against a real git repo. Each PR is listed once, by its title. The
  notes have an "Unsigned build" section linking `docs/install.md` at the tag.
- **Release notes also list cards merged locally (the user's call, 2026-11-19).** A merge whose subject is
  `Merge <EPIC|FEAT|STORY|BUG>-N: <title>` is listed once, as `<id>: <title>` with no PR number, in git's order among
  the PRs. Syncs (`Merge main into …`, `Merge remote-tracking branch …`, `Merge origin/… into …`) and merges naming no
  card are skipped. Reason: v0.1.0-rc.1's notes listed only 26 of the project's changes, since most work before #49
  was merged locally (`Merge FEAT-6: PRs, CI, merges and bugs`) and only GitHub's `Merge pull request #N` was read. The
  published rc is left as it is.
- **SHA-256 checksums** in the notes and in `SHA256SUMS.txt`, sorted by file name, in `sha256sum -c` format.
- **Dry runs:** a manual run, or a PR touching `release.yml`, `package.yml` or `tooling/release/`. They upload the
  notes and checksums as the `release-notes` artifact. Manual runs only work once `release.yml` is on main.
- **The version shows at the foot of the Settings nav** ("Version 0.1.0", shared with About via `versionText`),
  read from `app:info`, i.e. `app.getVersion()`. The installed smoke test checks it equals the version the installer is
  named with.
- **Docs:** README Install section, `docs/install.md` (first launch per platform, the tools, checksums) and
  `docs/releasing.md` (bump in a PR, tag main, push). A test checks the docs name the installers `pnpm package` builds.
- ADR 0040 amended.

## 2026-11-18 — Know what needs you, shaping (user)

- A new feature, FEAT-20 "Know what needs you", under EPIC-3, built after FEAT-19 Installers. FEAT-13 (App shell) is Done, so this is a new feature, not reopened scope.
- **Waiting agents (urgent):** an agent stalled on the user: an unanswered question, a tool approval (inline or in the Inbox), or a request to do something. Counted by agent, not by request.
- **Reviews (quiet):** a draft feature to review or a story at Acceptance, shown with a separate, quieter mark.
- Failed CI and merge conflicts don't count: agents fix those. A finished turn waiting for a reply doesn't count.
- **Switcher:** a dot on the closed switcher when another project needs the user; each project's count and review mark in the menu.
- **Taskbar and Dock:** a badge with the number of waiting agents across all projects.
- **Asking the user to do something** (run a command, sign in) is a Featra MCP tool with Done and Can't do it, not guessed from the agent's text. Featra never runs the command.
- Stories: STORY-66 See which projects need you; STORY-67 A badge on the taskbar and Dock; STORY-68 An agent asks you to do something.

## 2026-11-19 — STORY-66: which projects need you (dev)

- **A waiting agent is a chat with any request the Inbox hub holds**, read at wait 0, so an approval or question counts
  as soon as it's asked, inline or in the Inbox. Several requests from one chat count once. A finished turn holds no
  request, so it doesn't count. Any new request kind counts once the hub holds it, so STORY-68's request plugs in
  without a new rule.
- **A review is the Work list's own review rows**: a feature an agent drafted (`review`) or a story waiting at
  Acceptance (`awaiting`), the same rows that get the Review badge and Accept in Work.
- **One shared needs service behind `needs.watch`, pushing `needs.list` on any change** (ADR 0041). The first watch
  starts it, and it runs until the server closes. It holds the Inbox hub and one shared folder watch per open project
  through `watchProjects`, so a watch that fails is tried again at the next change of the project list. It answers at
  once with the waiting counts; a project's review mark follows when its first scan lands. So a slow scan never holds
  up the counts, and a reconnect causes no new scans. Folders match by `projectKey`, so case differences don't split a
  project on Windows and macOS.
- **The dot leaves out the current project**, which the user is already looking at. It sits on the switcher's avatar
  corner, and the switcher's name says what it means: "Switch project: website, another project needs you" or
  "…, 2 other projects need you".
- **With no current project, the dot shows when any open project needs the user**, since every one of them is
  another project. The needs are watched whether or not a project is current.
- **Menu marks:** the count uses the sidebar Inbox count's style (`.nav-count`), with the tooltip "1 agent waiting" or
  "2 agents waiting". The review mark is a hollow ring after it, with the tooltip "To review". Both are hidden from
  screen readers. Instead, the item's `aria-label` gives its whole name in one piece: "docs, 1 agent waiting, to
  review". The first build put the spoken words in visually hidden text, and Chromium joined it to the label with a
  space ("docs , 1 agent waiting"), which jsdom didn't. CI's e2e caught it, and a unit test now checks the label.
- **Code moves to keep files under 300 lines:** `MenuList` out of `MenuButton.tsx`, `useWindowSync` out of `App.tsx`,
  and the project setup messages out of `protocol.ts` into `protocol-setup.ts`. Behavior is unchanged.
- **Tests:** rules in work-format, the watch against the real server, Inbox hub and scanner, and the switcher through
  the real App with only the socket faked. One e2e journey covers two projects, with screens
  `feat20-switcher-dot` and `feat20-switcher-menu-marks`.

## 2026-11-19 — STORY-67: a badge on the taskbar and Dock (dev)

- **The server tells main the total, over the host channel, not the page.** The server watches the STORY-66 needs
  service with `watchWaitingTotal` and sends `{ type: "waiting", count }` on Node's IPC channel to the host (ADR 0015's
  host messages) at start and on each change. Main's badge renders it. The page doesn't relay it: the badge stays right
  while the window is hidden in the tray or reloading, there is one source for the count, and main reads nothing from
  the untrusted page. No new ADR: it is one more host message on the existing channel, the use ADR 0041 planned for.
- **The count is `waitingTotal`**, the sum of the switcher's per-project `waiting` across the open projects, in
  work-format beside the STORY-66 rules. An agent is in one project, so the sum counts each agent once; an agent of a
  closed project isn't counted, as in the switcher. Reviews are left out.
- **The needs service now starts with the server**, not at the page's first watch, since the badge watches it from the
  start. The page watched it at once anyway, so nothing else changes.
- **A server that exits takes its count to 0** on the host: its agents went with it, and a restarted server reports
  its own.
- **macOS:** `app.dock.setBadge` with the whole number, "" at 0. **Windows:** `setOverlayIcon` on the main window with
  an overlay drawn in code (a red disc, Windows' critical red `#C42B1C`, with white 5 × 7 digits; 32 px at scale 2, so
  16 points), the number up to 9 and "9+" past it, and the description "1 agent waiting" / "12 agents waiting"
  (the switcher's `NEEDS_COPY`), cleared with `null` and "". A hidden window loses its taskbar button, so the overlay is
  set again when the window shows. **Linux:** `app.setBadgeCount`, which only Unity-launcher desktops show; where it
  returns false, Featra logs "This desktop shows no count on the app's icon" once and keeps setting it.
- **The OS is called only when the count changes**, and not at all while it stays 0 from the start.
- **Tests:** the total in work-format; the watch against the real needs service, Inbox hub and scanner; the badge's
  calls per OS with only the Electron calls faked; the overlay read pixel by pixel; main's real server process reporting
  its count. One e2e journey across two projects runs on all three OSes. It reads macOS's Dock badge back from the Dock;
  Windows' overlay and Linux's count can't be read back, so it reads the calls Featra made (`featraTest.badge`), with
  the overlay as Electron took it (16 × 16, not empty).
- **Review fixes (Dev Lead review).** The overlay is set again on `show`, once more 200 ms later (Windows makes the
  taskbar button after the window shows and drops an overlay set before it), and on `restore` and `focus`, all in one
  helper, `keepBadgeOn`, which main attaches to every window it makes, the one re-created on `activate` too. The
  journey hides to the tray, reveals, and checks main set the badge again with the current count while the window was
  visible (`featraTest.badge.calls`). A stopped server's late messages and exit no longer reset the badge once a newer
  server runs. The host's project list is deduped by `projectKey`, so a folder sent in two cases counts its agents once.
  ADR 0041 is amended: the needs service starts with the server.
- **The tray shows it too (AC5, scope the user added).** While agents wait, the tray icon gets a red dot in its
  bottom-right corner (the badge's red, with a clear ring cut around it so it reads on a light or dark tray) and its
  tooltip says how many, in the switcher's words ("2 agents waiting"); at 0 it is the plain icon and "Featra" again.
  A dot, not a number: a 16-point tray icon has no room for digits, and the tooltip carries the count. The dotted icon
  is drawn once in code over the tray icon's own high-DPI pixels (`withDot` in badge-image.ts), so no image ships per
  state. `createTrayBadge` keeps the count, as the tray comes and goes with the Close button setting: a tray made while
  agents wait gets it at once. **macOS has no tray** (Featra keeps running in the Dock there), and the
  Dock's badge already shows the number, so nothing is added; `tray.setTitle` would mean a menu bar item Featra
  doesn't have. The journey answers the last agent with the window hidden to the tray and reads the tray's calls from
  `featraTest.badge.calls`, since a test can't read the notification area.

## 2026-11-20 — STORY-68: an agent asks you to do something (dev)

- **A request is an app approval, not a new kind of pending item.** `request_action` (Featra MCP) goes through the
  agent bridge's `action.request` to `chats.askAction`, which holds it on the approval desk like the MCP's other app
  approvals (`app: true`), named `request_action`, with the request as its input. So it shares everything a tool
  approval has: the chat card's place, the Dev Lead's mirror for a story session, the Inbox after the same wait, the
  notification as it arrives, and the count in the switcher and the badge (`waitingAgents`, `waitingTotal`), with no
  new code in the Inbox hub or the needs service. The client draws its own card for that name (`ActionRequestPrompt`)
  in the chat and the Inbox, and the Inbox calls it a "Request".
- **The answer is Done or Can't do it, with an optional reason.** Done is the approval's allow; Can't do it is its deny,
  and the deny's reason now rides on the desk's refusal (`Refusal.reason`, cut to the Deny reason's 500 characters) so
  the call can give it back. The agent is told "The user says it's done." or "The user couldn't do it: <reason>."; both
  are results, not errors, so the agent reads them as answers. Input that fails the checks (title, why, 1 to 10 steps,
  each with its text and an optional command, with limits) is refused with what to fix, and nothing is asked.
- **A request lives as long as its call, not its turn (review B1).** The MCP's CallTool handler passes the host's
  abort signal (`extra.signal`) to the tool. The MCP names each call (`action-N`) in `action.request` and sends
  `action.cancel` for it when the host drops the call: its tool timeout (Claude Code's `MCP_TOOL_TIMEOUT`, Codex's
  60 seconds) or Stop, which cancels the turn's tool calls. The server keeps an `AbortController` per call on each
  MCP connection and cancels all of them when that connection closes (the MCP's process died). The chat ending cancels
  it too. A turn ending doesn't: a background subagent can ask after the main result, so the next turn's end must not
  cancel it. The call then fails as cancelled, never as Can't do it, so the agent can tell a dropped call from the user
  saying no.
- **It stays open past the turn the way other app requests do.** The request carries the title as its `subject`, as
  `report_bug`'s does, so the chat's fold, the waiting count and the Inbox keep it after the turn's end. For a story
  session, the Dev Lead's mirror keeps the app requests the desk still holds (`desk.holdsApp`) when the session's
  turn ends; when the session ends they go.
- **Featra never runs a command.** A step's command is shown as text with a Copy button. Copy goes to main over a new
  `app:copy-text` IPC message, which only writes the clipboard (Electron's `clipboard.writeText`); under E2E it records
  the text instead (`featraTest.copied`), so the journey proves what was copied and that nothing ran (the stand-in
  agent's command would leave a marker file).
- **Any chat may ask, story sessions included**, when the project's MCP is on, as for the other MCP tools. A story
  session's request shows in its Dev Lead's chat with the story named, as its tool approvals do.
- **The notification says what is asked** ("<chat>: Sign in to the CLI", cut like a question), not
  "approve request_action".
- **The card stands in for the agent's raw tool row (review S1).** For `request_action`, `request_merge` and
  `report_bug`, the chat hides the provider's own row for the call (`mcp__featra__request_action` on Claude) once
  the app's card for it shows (`cardCalls` in work-format). A row pairs with the nearest card of the same tool in the
  same turn whose text fields match; a call refused for its input never becomes a card, so its row and error stay. The
  request card's head reads "Request" with no summary while it waits, and the title shows once.
- **A request's text can't hide what it says (review S2).** The title, why, each step's text and each command refuse
  control characters other than tab and newline (C0, DEL, C1), bidi embeddings, overrides and isolates, and zero-width
  spaces and the BOM. Zero-width joiners are allowed in text (emoji, some scripts) and refused in commands.
- **One Deny reason, everywhere (review S4).** `denyReason()` trims and cuts the reason to 500 characters for both the
  agent's answer and the chat's `tool-denied` event, and the reason field has that `maxLength`. The clipboard IPC
  copies at most a command's length.
- **No ADR:** one more MCP tool and app approval on existing paths, and one IPC message.

## 2026-11-23 — FEAT-9 Approval screen shaping (user and dev-lead)

- The approval screen is a full view, opened by Review from any active feature's Work row or card pane, whatever stage its stories are in.
- One Approve records the Accept and merges the feature to main. It replaces the card pane's separate Accept and Merge buttons. It is disabled, with the reason, until every story is Done or Cancelled and the merge is clear.
- If the merge fails after Approve, the Accept stands and a "Merge to main" retry appears.
- The change summary is built from the cards and git, at zero tokens. A Dev Lead summary written through the MCP shows too, labelled as the Dev Lead's.
- The diff is a link to GitHub's Files changed, for the feature and for each story, until the FEAT-14 Changes pane.
- Each criterion shows its test, its result and a link to the run that proved it. The run is stored with the proof.
- "Not yet" needs a reason, which goes to the Dev Lead's chat and the feature's history. The screen shows "Changes asked" until the Dev Lead marks it handled through the MCP or the user dismisses it. It creates no cards, and Approve stays available.
- STORY-25 is split: showing attached evidence is STORY-72, the design review of screenshots is STORY-73, and STORY-25 keeps the proof setting and screenshot capture.
- Stories, in order: STORY-69 Review a feature on one screen; STORY-70 Approve merges the feature to main; STORY-71 Ask for changes before approving; STORY-72 See attached evidence next to criteria; STORY-25 Choose the project's proof and capture screenshots; STORY-73 Design review of screenshots. STORY-70, 71 and 72 depend on 69; STORY-25 on 72; STORY-73 on 25.

## 2026-11-23 — STORY-69 Review a feature on one screen (developer)

- **The run that proved a criterion is a card event.** `ran:<n>@<run>` sits beside `proven:<n>` in the card's
  history, where `<run>` is `local` or a GitHub Actions run URL in the card's PR repository
  (`https://github.com/<owner>/<repo>/actions/runs/<id>`); any other URL, as an edited card might hold, is dropped, so a
  link labelled "CI run" never opens a foreign site. It is written with the proof through the shared evidence writer,
  so it survives a restart and travels with the card; the SQLite index is only a cache. Whenever a passing run differs
  from the stored one (a CI run after a local one at the same head, or a CI re-run) a new `ran:` is recorded;
  `unproven:<n>` drops it. The CI run is the first run whose own report passes every test the criterion links, else
  the newest run whose report holds at least one of them; with neither, no run is linked. Its URL is derived from the
  PR's repository, with the same pattern that validates PR links.
- **The Dev Lead's summary is the feature card's `## Summary` section**, plus a `summary` history event by
  `session:<chat>`. Only the Dev Lead's chat writes it (any other chat is refused, story session or not), through the MCP tool `write_summary` (agent method `feature.summary`),
  since `update_card` refuses features. It is written where the feature's branch has its card (`writeFeature`), in the
  card lane like every card write. The screen labels it "Written by the Dev Lead"; with none, there is no heading.
- **One server watch builds the screen.** `review.watch` composes the feature's Work row, each story's and bug's card
  view, git's numstat and the links, and pushes again on every scan, so stage moves, checks and proof show live.
  Cancelled stories are left out. Diffs are read in the background and cached by the commits they compare, an open story's
  by its branch tip even without a worktree, so pushed commits refresh its counts: a merged story's from every merge
  round's parents (Featra's subject built from `mergeCommitMessage`, GitHub's PR or git's merge subject), each file
  counted once, an open story's from its branch against the feature's, the feature's against the base. A finished read
  re-runs the watch's listeners against its last scan instead of scanning again. Card files count, as on GitHub's Files changed.
- **Files changed links:** a story's PR `/files`; the feature's PR `/files`, or before it has one a GitHub compare of
  base...branch. Links open in the OS browser.
- **The feature's own checks** exist once it is accepted (ADR 0037); before that the screen says "No checks run yet".
- **Where Review shows.** On the active feature's Work row as an icon, like the progress button, so the name cell still
  reads as the title and "Review" stays the Draft badge's word (STORY-8); in its card pane as a button that says
  Review. Not in a chat's docked card pane, which has no screen to open. The screen replaces the Work list in place;
  Back restores focus to the row's Review.
- **The screen's header, from the screenshot review:** it counts the stories done once ("1 of 2 stories done") and
  beside it only the stages not done (the Work row's `notDone`, "1 in progress"), not the bar's full breakdown.
  "Written by the Dev Lead" is plain secondary text, not link-coloured. Back has no action-button left margin, so its
  edge lines up with the title and content.
- **Seams:** FeatureEnd's Accept and Merge are unchanged; STORY-70 puts Approve on this screen. STORY-71's "Changes
  asked" and STORY-72's evidence go in the screen's body.
- **No new ADR:** ADR 0033 is amended for the stored run and ADR 0004 names the `ran:` event.
- **BUG-39, found by the gate:** `vi.waitFor` and `vi.waitUntil` keep vitest's own 1 s default, which the hang
  guard doesn't set. The BUG-28 wait scan now flags one left at that default; the one in story-acceptance.test.ts
  waits with `until`.

## 2026-11-23 — STORY-70 Approve merges the feature to main (developer)

- **Approve is one click: Accept and Merge to main together.** It merges a finished feature (every story and bug Done
  or Cancelled, at least one Done) through FeatureEnd's own merge path (ADR 0037): the facts are judged, the merge goes
  ahead only at the judged tips, a merge commit, never a rebase, with the same reasons in the same order. The user's
  Accept is carried in the Done card (`accepted` by `user`, then `merged` and Done by `system`). Nothing is committed to
  the feature branch first, so the merge is at the commit whose checks passed.
- **A merge that fails after Approve keeps the Accept.** Any refusal or failure of the merge records the Accept on the
  feature branch, as Accept did, and the error is shown in one sentence. The screen's button is then "Merge to main",
  with the same reasons beside it: it is the retry. When main moved, the Dev Lead is told to merge main in, as before.
- **The feature's PR opens once it is finished, not on Accept.** With GitHub usable and `openFeaturePrs` on, the
  server opens (or adopts) the PR as soon as the feature is finished, so CI has run before the user approves. Create
  PR and Re-run are offered for a finished feature too. Facts and checks are read for finished features, not only
  accepted ones. A PR that fails to open leaves its note and isn't retried on every read.
- **A PR merged on GitHub settles only with the user's yes.** A finished feature whose PR merged on GitHub before the
  user approved or accepted it isn't settled; its facts are dropped. A PR merged by Approve whose Done card couldn't be
  committed onto main then (for example GitHub couldn't be fetched) settles on a later read with the Accept: the
  server remembers, in memory, that the user approved it.
- **The approval is part of the review.** `review.watch` carries `approval` (step `approve`, `merge` or `merged`;
  `ready`; `reason`; `base`), built by work-format's `featureApprovalOf`: the unfinished stories first, then the merge's
  reason, or "Checking…" before the first read. Once merged, the screen says "Merged to main" with any leftover notes.
- **The card pane has no Accept or Merge.** A feature's card pane keeps Review, its link to the screen; its PR and
  Checks sections stay. The socket method `feature.accept` is replaced by `feature.approve`.
- **Tests changed by the spec, not weakened:** the card pane's Accept and Merge tests moved to the review screen
  (feature-end.test.tsx), the e2e `merge-feature.spec.ts` became `approve-feature.spec.ts`, and the server's "Create PR
  isn't offered before Accept" became "isn't offered before the feature is finished" plus "is offered once finished,
  before any Accept".
- **"Accept opens the PR when it fails to write" now starts from a failed auto-open.** The review test (Should-fix 5)
  kept its assertions; its PR's first open fails (`createFails`), so Accept is still the one that opens it.
- **A read that opens the PR stops once FeatureEnd closes.** That test exposed a read opening the PR as the server
  closed and then scanning, which reopened the project's index and held its files (the test's cleanup hung on
  Windows). `openPr` and `refresh` now stop when closed; the test is its regression.
- **ADR 0037 is amended** for Approve, the PR opening at finish and the settle rule.

## 2026-11-23 — STORY-70 review fixes (developer)

- **A PR merged on GitHub at the branch's commit before Approve no longer waits forever.** Its facts say `landed`
  (`FeatureMergeFacts.pr`), which nothing else outranks: Approve stays on, and the screen says "Merged on GitHub.
  Approve to finish." Approve then settles it with the user's Accept in the Done card; `gh pr merge` isn't called. This
  supersedes "its facts are dropped" above; a PR merged at another commit still waits, saying so.
- **Approvals are durable.** The user's Approve is recorded before its merge starts in
  `<git common dir>/featra/approved.json` (server `feature-approvals.ts`), beside the card index, so every checkout
  shares it and nothing is committed. A PR merged by Approve whose Done card couldn't be committed then settles on a
  later read, after a restart too. An approval is dropped once its feature is no longer finished and unaccepted
  (settled, or its Accept recorded on the branch); what was read is forgotten on unwatch.
- **GitHub's word decides after a `gh` failure.** When `gh pr merge` fails, the PR is read again; merged at the judged
  tip, it settles as Featra's instead of recording the Accept on the branch.
- **A Done card main can't take now says Featra will finish it.** The merge's note is "Merged. Featra will mark it Done
  on main." (`FEATURE_END_MESSAGES.settleLater`), also beside Merge to main for a landed, accepted feature. A read checks
  a merged PR before whether main has the branch, so a user's pull of GitHub's merge doesn't skip the settle.
  After such a pull main owns the feature's card (its branch is in main's history and not checked out), so the read and
  the settle also look at a feature whose card on main isn't Done yet (server `lookAtLanded`).
- **One source of truth for a feature's checks on the review screen (from the screenshot review).** A feature with a
  PR shows its checks on the PR line only; the empty "No checks run yet" Checks section is hidden then, rather than
  mirroring the PR's checks into a second place. Checks run here still show their own section. Without a PR the
  empty section stays.
- **A merged feature's PR reads Merged.** The server stops reading a merged feature's PR, so the review screen shows
  the PR as Merged from the card's own merge record (the approval's `merged` step), as it shows Open before.
- **A merged feature's stat stays what it merged.** The feature's files and lines were its branch against the base
  (`base...feature`), which is empty once the base has the feature. Once it does, the range starts at the first parent
  of the base's merge of the feature's tip (server `review-diffs.ts`), so later commits on main stay out. A feature
  that reached the base without a merge commit keeps the old range.
- **Merge to main waits for the stories as Approve does.** The retry is off, and refused, while a story or bug under
  the feature isn't Done or Cancelled, with that reason first.
- **The server's separate Accept is gone.** `features.accept`, its PR-opening path and the card pane's unused
  `CardView.featureEnd` are removed; their tests were ported to Approve, Merge to main after the Accept on the branch,
  and Create PR's retry (review Should-fix 5 now proves the PR's record is retried, adopting the PR GitHub has).
- **Tests changed by the spec, not weakened:** "doesn't settle a PR merged on GitHub before the user approved it" now
  expects the landed state instead of no facts, and "settles later" expects the new note.

## 2026-11-23 — STORY-71 Ask for changes before approving (developer)

- **"Not yet" sits beside Approve** on the review screen and reuses Send back's form with its own words ("What to
  change", Send, Cancel). It can't be sent without a reason; a refusal keeps the reason in the field.
- **No live Dev Lead chat: refuse, record nothing.** The Dev Lead is found as shaping finds it (`drafted-by`, else a
  story session's parent; server `feature-lead.ts`, shared with the feature facts) and resumed with `chats.open`. With
  none, "This feature has no Dev Lead chat."; with a chat Featra no longer has, or whose project is closed, "The Dev
  Lead's chat is gone."; a busy chat refuses as a send does. Nothing is logged, queued or created, so the screen never
  says "Changes asked" for a reason nobody received. Queueing it for a later chat was rejected: the user would think the
  Dev Lead had it.
- **Send, then record**, as Send back: the reason reaches the chat as "Changes asked on FEAT-n: reason", then
  `changes-asked` is committed on the feature branch; a failed record answers `recorded: false`.
- **Rounds.** Asking again while changes are asked adds to the same round (the screen lists every reason); asking after
  the Dev Lead's reply starts a new one, and the reply stays on the screen until then. The state is replayed from the
  history only, so a restart shows the same thing.
- **The MCP tool `mark_changes_handled`** (agent method `feature.changesHandled`) follows `write_summary`: Dev Lead chats
  only, story sessions refused, taught in its description that a chat reply alone doesn't clear "Changes asked". Its
  reply is logged as `changes-handled` by `session:<chat>` and shown as "Changes made", "Written by the Dev Lead".
- **Handled and Dismiss only while changes are asked**, checked inside the card lane: of a reply and a Dismiss made at
  once exactly one is kept; the late one is refused ("No changes are asked on FEAT-n: the user dismissed them, or their
  ask wasn't recorded.", which also covers a reason the chat got but the history write lost).
- **Approve is untouched**: `featureApprovalOf` ignores these events, so Approve stays as it was while changes are asked.
- **ADR 0042** names the three events (`changes-asked`, `changes-handled`, `changes-dismissed`).
- **The fake Dev Lead's MCP turns share one helper** (`leadToolTurn` in fake-agent-turns.mjs), for `write_summary` and
  `mark_changes_handled`.
- **Review fixes (PR #86):**
  - A merged feature drops "Changes asked" and its Dismiss (its approval step is `merged`); the history keeps the round.
    The watch payload is unchanged: the screen decides.
  - Only the feature's own Dev Lead (`leadOf`) may mark its changes handled or write its summary; another Dev Lead chat
    is refused with "You don't lead FEAT-n." The check lives in the writers (server `feature-lead.ts` `mustLead`), in
    the card lane, so the MCP and any later caller get it alike. The STORY-69 e2e's summary chat now leads FEAT-2 (its
    `drafted-by`), as the drafting chat would.
  - The reason is kept with plain newlines, as the reply is, and both limits read "2,000 characters".
  - `dirParams` and `unwatchParams` moved to protocol-frames.ts (re-exported) to keep protocol.ts under 300 lines;
    services.ts shares the GitHub options as one `gh` object.

## 2026-11-24 — STORY-72 See attached evidence next to criteria (developer)

- **One shared component, `AcEvidence`**, shows a criterion's evidence in both the card pane (`AcSection`) and the
  review screen (`ReviewItem`). It reads through an `EvidenceContext` the two screens provide and opens files through an
  `OpenFileContext` (the `ExternalLinkContext` pattern), so neither screen knows how evidence is fetched.
- **Two server methods, `evidence.read` and `evidence.open`** (`{ dir, id, path }`, open projects only), in their own
  `api-evidence.ts` so api.ts and protocol.ts stay under 300 lines. ADR 0043 records how files are served and limited.
- **Only a path the card links is read**, and it must pass `evidenceLinkError` (moved from the server's card report to
  work-format `evidence-link.ts`, so the link rules, the image types and the copy live in one place).
- **Read from the copy whose criteria are shown** (`shownFrom`): from disk with `update_card`'s rules when it is checked
  out, else from git at that copy's revision (`ls-tree` for a plain blob, never a link, then `cat-file`). At most 1 MB
  (`EVIDENCE_BYTES`).
- **Screenshots are png, jpg, gif and webp**: a 120 by 64 thumbnail that opens full size in an in-app overlay (the
  shared `Dialog`: Escape closes it, focus returns to the thumbnail, the card stays open). Anything else is a link.
- **Opening never touches the original**: the server copies the file into `<data>/evidence-open/<random>/<name>`
  (cleared once per run); the desktop main process (`openEvidence` IPC, `evidence-open.ts`) opens it only if its real
  path is inside that folder, with the OS for documents and images (`EVIDENCE_OPENABLE`), and shows anything else, such
  as a script or a page, in its folder rather than run it. The server's data folder is Electron's `userData`
  (`FEATRA_DATA_DIR`), the folder main checks.
- **A file that can't be shown gets a short note** ("Evidence missing", "Can't open evidence") beside the criterion; the
  criterion's text and the rest of the card render as before.
- **The e2e journey** uses the fake agent's `FEATRA_E2E_REPORT=evidence` turn (`fake-agent-evidence.mjs`): it writes a
  real PNG and a text file and links them through the real `update_card`; the spec removes a third linked file to show
  the missing note.
- **STORY-25 seam**: captured screenshots linked as a criterion's `evidence` show through the same `AcEvidence`, with
  nothing new to build on the screen.
- **Review fixes (PR #87):**
  - No part of an evidence path may be a link or junction: `evidenceOnDisk` checks each part with `lstat` as it walks.
    Before, only the file itself was checked, and a junctioned story folder let `evidence.read` serve any file in the
    checkout. The same check guards `update_card`'s links.
  - Evidence is read from the watch's last good scan (`WorkWatches.shown`), not `watches.scan`, so a read never queues
    a rescan of every card. ADR 0043 notes the cost.
  - `AcEvidence` reads again with each new revision of what is shown (the card's view, the review): a file attached
    since, or one a read couldn't get, shows once the card changes, and what was read stays shown meanwhile.
  - The host's contexts moved to `HostProviders`, which brings App.tsx back under 300 lines. The open copy's fallback
    error is `EVIDENCE_COPY.failed`.
  - Desktop: `openEvidenceFile` makes the open-or-show call against an `EvidenceShell` (Electron's `shell`, or a
    recording one in E2E runs), and a test proves a program is only shown in its folder.
  - CONTEXT.md defines **Evidence file**, as distinct from **Evidence state**.
  - E2E (Windows) failed once at `chat-list.spec.ts:34`, waiting for the provider group. The page snapshot shows the
    group arrived just after the 5 s wait, and nothing in this change touches it. Filed as BUG-40, with one rerun.

## 2026-11-24 — STORY-25 Choose the project's proof and capture screenshots (developer)

Built on the card's decisions of 2026-11-24 (dev lead); ADR 0044 records the dev-server lifecycle and capture path.

- **Where the setting lives**: `.featra/config.yaml` (`proof`, `devServerCommand`, `devServerUrl`, `testScreenshots`),
  shown in Settings > Project > Proof beside Checks and Pull requests, so it travels with the project like the check
  command. The dev-server command runs only once confirmed in Settings (`dev-server-confirmed.json` in the data
  folder), as a check command does: a command changed through git is a note, "Dev-server command not confirmed",
  until the user confirms it.
- **When the question is asked**: when a Dev Lead chat drafts the project's first feature (exactly one feature after
  the draft) and `proof` is unset. The card says "when the first feature is shaped", so a project that had features
  before Featra is not asked; its proof is chosen in Settings. It is the app's question on the chat's question card
  (subject `proof`), so it costs no tokens and stays open past the turn; it isn't asked twice while it waits.
- **Page listing**: `update_card`'s criteria take `page`, a route on the dev server (`/settings`), kept on the
  criterion's line as `(page: /route)` between the test and the evidence. Capture happens when the agent's report
  moves the story to In Review, the moment the work is claimed done; the tool's answer says what was captured and asks
  the agent to commit it with the card.
- **Test screenshots**: a file in `testScreenshots` named `<STORY-ID>-ac<n>[-anything].(png|jpg|jpeg|gif|webp)`,
  any case, `n` counting criteria from 1, the first by sorted name winning. A criterion that lists a page under
  screenshot proof takes the captured page instead; an agent's own evidence is never replaced. Test screenshots are
  attached whatever the proof, since they cost nothing.
- **Dev-server lifecycle**: one per story worktree, reused, two asks sharing one start; a free port when the URL's
  is taken and the command takes `{port}` (also set as `PORT`); 60 s to answer, then "Dev server didn't start" with
  its last 20 lines; stopped when the story merges or is abandoned, its project closes, or the app quits. A process
  that already exited is never signalled.
- **Quit order** (found in CI on Windows): main used to exit without waiting for the server, so Node's job object
  ended the server mid-shutdown along with each dev server's shell, but not the node process the shell started. That
  orphan held the app's inherited stdio and the app never finished closing. Now the server stops its dev servers
  first when the host goes, and main waits for the server to exit (5 s at most, then ends it) before exiting.
- **Capture path**: Electron main loads the page in a hidden 1280×800 window and answers the server over the host's
  IPC channel, PNG or, over 1 MB, JPEG. Only `localhost`/`127.0.0.1` pages load, and a Preview window navigates only
  within its dev server. The server's tests fake the capture and the process runner; the e2e journeys run the real
  thing against `apps/desktop/e2e/fixture-dev-server.mjs`.
- **Failures** are notes on the criterion in the card pane (the dev server's output folded in a disclosure), never a
  refusal of the move. Notes live in memory; the next move to review tries again.
- **Review fixes (Opus review of PR #88)**: a port counts as taken when anything listens on either loopback
  (127.0.0.1 or ::1) or its URL already answers before Featra starts a server, and a server whose own process exited
  before its URL answered didn't start, so another worktree's code is never captured as the story's. A page is
  captured only when it is a route that keeps the dev server's origin (`pageUrl`), and main checks that origin again;
  every web contents is guarded against navigations and redirects off its dev server's origin, and dev-server windows
  run in their own partition (`featra-dev-pages`) that denies every permission. A new screenshot removes the
  criterion's earlier ones of another type. Recorded in ADR 0044.

## 2026-11-24 — STORY-73 Design review of screenshots (developer)

- **Who reviews** (user decision, 2026-11-24): the Dev Lead chat that delegated the story, through `update_card`'s
  `designReview`: `{findings}` or `{clear: true}` (with `stage: "Acceptance"` in the same call when it moves the story
  on). The story's session reports `{fixed: true}` after findings, which captures the screenshots again and tells the
  Dev Lead again. Featra starts no session for the review and injects no prompt: `update_card`'s description is all the
  agents are taught. Recorded in ADR 0045.
- **Has screenshots**: a criterion's evidence is a screenshot Featra attached, `ac<n>-page.*` (a captured page) or
  `ac<n>-test.*` (a matched test screenshot) in the story's evidence folder. An agent's own image doesn't count.
- **Setting**: `designReview` in the project config, unset meaning on when `proof` is `screenshots` or `both`. A switch
  in Settings > Project > Proof, "Design review of screenshots", below the proof.
- **Gate**: on agents' reports only. A report can't move the story to Acceptance until the review is cleared, and with
  the check on it can't skip from before review straight to Acceptance. The user's own stage edit isn't gated.
- **Round**: each move into review from before it starts a new review, so a story sent back is reviewed again. Each
  finding, fix and clear is a `design-review` event in `history[]`.
- **Notice**: "STORY-N waits for design review: Screenshots in <folder>: <files>", held while the story's turn runs
  and batched with its turn notice; "Findings fixed." comes first after a fix.
- **Findings** reach the story's session as "Message from the Dev Lead:" with how to report them fixed. A session that
  is working, stopped, queued or merging refuses them and nothing is recorded.
- **Dev Lead chat gone** (the session has no parent chat, or it isn't listed): the card's design review says so and
  offers Clear review (recorded as the user's, and the story moves to Acceptance) and Send back, which is allowed while
  the review waits.
- **Card**: "Design review: waiting", "findings sent" (with the findings) or "cleared", in the card pane's actions.
- **Internal**: `stageCeiling`, `reviewStage`, `checksApply` and `inReview` moved to `review-stages.ts` so the design
  review rules can use them without an import cycle.

## 2026-11-25 — STORY-73 review fixes (developer)

- **Capture window**: while a story's screenshots are being captured after its move to review, a report that moves it
  to Acceptance is refused ("STORY-N's screenshots are still being captured: move it on once they're attached.").
- **Auto-merge** waits for the design review: a story whose review isn't cleared doesn't merge on its own. Merge by
  hand isn't gated; it is the user's call, as for a held story.
- **Dev Lead gone** on the card uses the same test as notice delivery: no parent chat, or it is gone, closed or can't
  run.
- **Who reviews**: only the chat the story's session nests under, which started it. The chat that drafted the feature
  can update the card, but its findings and clears are refused.
- **Rounds** (Dev Lead decision): any move into review starts a new round, including the user moving a story back from
  Acceptance. A clear from an earlier round never carries over.
- **Findings** are delivered only after every other check on the report has passed, just before the card is written.
- **Send back** beside Accept (a story's Work row, its session's end) is the same compact action button as Accept, not the dialog's larger button, so the row stays on one line. It predates STORY-73 (STORY-23), and showed in its Acceptance screenshot.
- Recorded in ADR 0045.

## 2026-11-27 — FEAT-10 In-app browser and annotations shaping (user and dev-lead)

- The Browser pane is docked in the main window beside the chat or card pane. Proof keeps its own preview window.
- It previews a story's worktree or the feature branch, starting the dev server with Proof's Preview command. You can type any URL; pages run without Node access in their own session.
- The device toolbar works like Chrome's: Responsive mode with drag handles and size fields, device presets, and custom devices.
- Unsent annotations are lost when the pane closes; closing with unsent annotations asks first.
- The source-file hint is best effort, from the page's dev build (React and Vite first).
- Send puts one draft in the target chat's composer, with screenshots attached; nothing is sent until the user sends it. The target is the preview's session (the story's, or the Dev Lead's for a feature) and can be switched.
- STORY-40 stays in FEAT-10 and is built last, on the same pane.
- Stories, in order: STORY-74 Preview in the Browser pane; STORY-75 Annotate the page; STORY-76 Send annotations to the session; STORY-40 Agents drive the in-app browser.

## 2026-11-27 — STORY-74 Preview in the Browser pane (developer)

- **Where it shows**: a view of its own in the main window, drawn over the pane's viewport; not an iframe or webview tag. It hides while a dialog covers the window. One pane per window; opening it for another card replaces it.
- **Where it docks**: right of the card or chat pane, which keeps its minimum width. It has its own width limits (360 to 1920 px, half the area by default), resized by its handle like the card pane.
- **Session**: `featra-browser`, in memory, apart from the window's and Proof's. No permissions, no downloads, the system's proxy. Any http or https address; nothing else. A page's new window loads in the pane.
- **Feature preview**: in the feature branch's checkout, or a temporary detached worktree at its tip, removed when the pane closes. A dev server already running is reused, and only a server the pane launched is stopped.
- **Devices**: shown through the DevTools Protocol (viewport, pixel ratio, touch), scaled down to fit, never up. The view keeps its own size (`dontSetVisibleSize`), or the page is drawn at its scale twice (found in the screens, caught by the journey). The user agent stays as is.
- **Device choice remembered per project in the UI state**, not the project's settings as the brief suggested: those are committed, and how one person previews is theirs, as Work's layout is.
- **Fixture page** has a viewport meta, as real dev pages do, so a phone preset reports the phone's width.
- Recorded in ADR 0047.

## 2026-11-27 — STORY-74 review fixes (developer)

- **A feature's fresh checkout installs first** (Dev Lead decision): a worktree that already has the feature branch serves it as is. A temporary checkout runs the project's install command before the dev server: Proof's new optional `devServerInstall`, confirmed like the dev-server command, or else the lockfile's (`pnpm-lock.yaml` → `pnpm install --frozen-lockfile`, `package-lock.json` → `npm ci`, `yarn.lock` → `yarn install --frozen-lockfile`); no lockfile, no install. The pane says "Installing dependencies…" meanwhile and shows the install's last lines when it fails. Proved on a real npm project in `browser-install.test.ts`.
- **Dev servers have holders**: Preview, capture and each pane hold the server they use, and it stops only when the last lets go. Closing the pane no longer stops a server Preview reuses.
- **A page that reloads or crashes closes its pane**: the main process closes the window's pane when the window's page starts a new document or its renderer goes; the server stops a socket's panes when it closes. Pane keys carry the page load's own id, so a reloaded page never names the last one's pane.
- **Quit**: every dev server is still stopped first and at once (host-gone.ts), but its process is kept until it exits; the panes then close, each waiting up to 3 s for its server to end before removing its checkout. A checkout whose server hasn't ended is removed when its project next opens (a sweep of `featra-feature-preview-*` in `git worktree list`). The checkout helpers are shared with a feature's checks (`temp-checkout.ts`).
- **An address the user goes to is theirs**: it shows while the dev server starts or after it failed, and the server coming up doesn't take the page back.
- **New windows**: only a new tab or window asked for by the page's own origin loads in the pane; a background tab, a frame of another site, and a `noreferrer` link (no referrer to check) are denied.
- **The view hides** under the app's menus and open listboxes too, as under dialogs.
- **Keyboard**: the page's place in the pane is a Tab stop that gives the page the keyboard; Escape in the page closes the pane, as in the other panes.
- **Smaller fixes**: Browser in a chat's header only when its card can be served; the size fields apply on Enter or leaving them, not on each key; bare LAN addresses and `.local`, `.test` and `.localhost` names load over http; a device's pixel ratio is kept within 0.5 to 5; the pane's header reads "Browser · STORY-n"; a device scaled to fit shows its scale ("74%") beside its size, as Chrome does.
- **For STORY-40**: `BrowserHandle` names its project and story or feature. Agent-driven navigation needs its own host allow-check (ADR 0047).
- Recorded in ADR 0047.

## 2026-11-27 — STORY-75 Annotate the page (developer)

- **Injection**: the overlay runs in an isolated world of Featra's own (`featra-annotate`), over the DevTools Protocol, and reports by a binding only that world has. No preload, no Node, nothing in the page's main world. Only the world's current context counts; another world's, the page's or a left document's call is ignored. The overlay acts only on trusted (user-made) events and draws in a closed shadow root.
- **Trust boundary**: the overlay's reports are untrusted input, read by kind, capped in size and cut to length in the main process; the window reads the list defensively again and takes only a PNG data URL as a screenshot. Page text shows as text only. The screenshot is the main process's own capture.
- **Data model**: the main process owns the list, one per pane; the window mirrors it. `BrowserHandle.annotations` has `list()` and `clear()` for STORY-76 and STORY-40. Elements are deduped by selector. A region is kept in document coordinates with the element that holds it.
- **Numbers close up** after a delete: they are the list's order, as the markers show.
- **Markers** follow their element by the overlay's reference, else by selector on the same address, the hash ignored.
- **Source hint**: React 19's dev stack, React 18's `_debugSource` and `data-inspector-*` attributes, read in the page's main world from the picked node, parsed in the main process; Vite's `/@fs/` paths keep their leading slash (a bug the test found first).
- **Console errors**: the page's since its document loaded, the last 20, each cut to 500 characters.
- **The close ask** covers Close, Escape, the Browser toggle and another card's Browser. Leaving the view or reloading the window closes the pane without asking (STORY-74's rule); on the roadmap.
- **No tokens**: capturing, commenting, editing and deleting ask nothing of the server, proved in the client test.
- **The journey** drives the pane's page by `sendInputEvent`, as Chromium marks it the user's own input.
- Recorded in ADR 0048.

## 2026-11-28 — STORY-75 review of PR #96 (developer)

- **Later pages**: the overlay waits for a new document's root element before it mounts, so it shows after a reload or a link; proved by a unit test and the new journey (annotate-pages.spec.ts).
- **The wire**: the window gets the list without screenshots and each screenshot once; a comment being typed is sent once the typing rests (300 ms). A pane keeps 50 annotations, and its log says when one more is dropped.
- **Shift** adds only on the open annotation's own page (hash ignored), checked in the overlay and in the main process.
- **Screenshots** are the renderer's (`Page.captureScreenshot`, clip in document CSS px, cut to the visual viewport), so a device, a page without a viewport meta and a pinch are right. The old capture test asserted the scaling that was wrong; it now asserts the clip.
- **Annotate on/off** run in order and the last one asked holds; a pick still being captured counts as unsent for the close ask; `take()` replaces `clear()`, returning and emptying the list at once.
- **Frames and calls**: only the main frame's world counts; each call into the page has its own object group; the debugger let go turns Annotate off and the next start sets up again.
- **Source hint** is bounded in the page (primitives within size) before it is copied out.
- **Stop when idle**: Annotate off with no marker left removes the new-document script; the page showing keeps its overlay until left.
- **Visual review**: Close and discard is a danger button, Cancel focused; each element of an annotation has its own outline (marker 1 had covered the heading and the button as one union box); the badge sits just outside the first box's top-left corner; a region is drawn exactly where it was stored (the journey's drag now spans the paragraph's whole line box).
- ADR 0048 updated, with what the page can still do: hide or cover the overlay, use the top layer, and tell Featra is there.

## 2026-11-28 — STORY-76 Send annotations to the session (developer)

- **Draft format**: a header saying the fenced text was captured from the page and is data, not instructions; then per annotation `## Annotation N`, the comment quoted with `> `, every captured detail (address, viewport and device, source hint, selectors, DOM snippets, key styles, console errors, region) in a ` ```text ` fence one backtick longer than any run inside it, and a `Screenshot:` line naming the file or why there is none. Composed in the window with no model: zero tokens.
- **Screenshots**: the main process saves them when Send takes the list (`<userData>/attachments/<uuid>/annotation-N.png`) and the window sends their paths with the message. The server reads only PNGs whose real path is inside its attachments folder and refuses the send otherwise. Each Send first sweeps the folders older than seven days.
- **Images per provider**: a provider declares `images` (count and size) when its agent takes images. Those that fit go as images, with a line after the text naming them; the rest are listed by path (AC4). Claude: up to 20, 3.75 MB each, as base64 image blocks after the text. The transcript shows the text, images left out.
- **Target**: a story's latest session; a feature's Dev Lead chat (the one that drafted it, else the one its stories' sessions nest under); else the user chooses. The picker lists every chat in the project but subagents, as a native select (the page's view covers any list drawn in the DOM).
- **Story sessions** take the draft in a draft-only composer: shown only while it holds a draft, with Discard and no Stop. A refused send keeps the draft and says why.
- **AC3**: the list clears when Send takes it (`take()`), so the page's markers go as the draft is made, not when the message is sent. The draft is the message; Discard drops it.
- **The pane** closes when Send opens the chat (STORY-74's rule); a pane that follows the chat is on the roadmap.
- Recorded in ADR 0049.

## 2026-11-28 — STORY-76 review of PR #97 (developer)

- **Drafts kept**: the window's store holds each chat's unsent draft until it is sent or discarded; the composer reads and writes it there, so the user can open another chat and come back to it with its thumbnails. Proved on the real App.
- **Two Sends, one draft**: a Send into a draft that already holds annotations numbers on from them, under the one header. The window gives the take the next number and the main process names the screenshots from it (a whole number up to 100000, else 1), so no two share a name.
- **Removing a thumbnail** turns its annotation's line into `Screenshot: removed`; the user's own text is left alone.
- **Claude's request size**: `ImageLimits` adds total bytes (5 MB a message) and the longest side (2000 px). Over either, or with a size that can't be read, an image is listed by path, not shrunk. The limits test checks real encoded sizes through `userMessage`. Claude Code owns the history, so a session with many full image messages can still pass the 32 MB request limit; recorded in ADR 0049.
- **Lazy reads**: the server reads each PNG's header for its size and the bytes of only the images the agent will take.
- **Links**: a test refuses a file link and a folder link in the attachments that point out of it.
- **Sizes**: `api.ts`, `services.ts` and `chat-manager.ts` under 300 lines (`api-guards.ts`, `services-agents.ts`, `chat-start.ts`). ADR 0048 added to the ADR list.

## 2026-11-28 — STORY-76 sent back: annotations as attachments (developer)

- **The user's reason**: "I was hoping it was more like Codex where the attachment carries the information … it doesn't put anything in the prompt. It's just attachments." The text draft (header, quoted comments, fenced details in the composer) is superseded; ADR 0049 revised.
- **Composer**: one "Annotations · N" chip (the app's chip style, no icon) beside the user's empty text box, with a ✕ to remove them all. Its card (hover or focus) has a row per annotation: thumbnail, the element's kind, its text muted, the comment, edit and delete. A second Send adds to the same chip, numbered on; deleting doesn't renumber, since the screenshots show their numbers.
- **Markers**: the main process draws each annotation's outline and number into its screenshot as it saves it, in the overlay's blue, so the agent sees what the user pointed at.
- **The message**: the user's text as typed, then the screenshots, then one details block (number, comment, page details as JSON in a fence, each screenshot's path and whether it was attached), carried apart to the provider. Page text stays labelled as data. Nothing is added to the prompt.
- **Thread**: the sent message shows the text, the screenshots as thumbnails and the chip, whose card is read-only with no thumbnails (as Codex does); the details block is never shown as text, live or read back from the session file.
- Kept: the target and picker, a draft per chat until sent or discarded, take() clearing the pane, the attachments folder and its path checks, the image limits with the list-by-path fallback, and zero model calls.
- **Split by source, never by content** (`annotation-sources.ts`, `annotation-details.ts`): what Featra measured always goes (selector, tag, role, box, viewport, the address without query, fragment or user, the source hint, computed styles from one fixed list with any string or url() value dropped). What the page wrote (text, markup, console) goes only for a loopback host, where Featra's previews run, decided on the server from the address read whole by the URL parser, so look-alikes are external; it goes after the measured fields under its own label and fence. For any other page one plain line says it was left out. No model is asked and no text is judged.
- **Residual risk**: a screenshot can show page text, and the selector is shaped by the page's markup, so an external page can still put words before the agent. Tool approvals stay the backstop. Recorded in ADR 0049.
- **Look**: Codex's behaviour, Featra's look. The pattern was informed by common ADE annotation flows, and the visuals use the Featra design system (tokens, chip, tag and menu styles); STORY-75's toolbar is kept.
- **Tests replaced**: the text-draft tests in the client (annotation-draft, composer-drafts, send-annotations), the image-paths check in work-format's chat.test.ts, the server's imageMessage tests, and the journey's draft-text assertions, each by its attachment-flow counterpart; listed in the PR.

## 2026-11-28 — STORY-76 review of the rework: what an external page can shape (developer)

- **Source hint is page-written**: a page's framework writes it into its markup, so it goes with the element's text and markup, only for the user's own dev server. Was measured; ADR 0049 corrected.
- **Tokens, not text, from an external page**: the selector keeps only steps of a fixed shape (an id, a tag with `:nth-of-type`, or a `data-testid`, each a plain token); tag and role are kept only as short tokens; a style value only when every word of it is a keyword its property takes, a number with a unit, a hex colour, or a colour or `calc` function of numbers.
- **Own dev server**: `isOwnDevPage` also takes any address `isDevServerUrl` takes, so the two can't disagree (today both are loopback).
- **A pick across a navigation is dropped**: the annotator reads the address, a navigation count and the frame's world when a pick arrives and drops the capture if any changed, so page text never goes under another page's address.
- **Composer**: the 50-annotation limit holds Send back with a notice; a refused send joins with anything that landed while it was on its way; numbers are never given twice, even after deleting the highest or clearing the chip.
- **Look**: thumbnails show the whole marked screenshot from its top left; the badge sits inside the image with a margin; the thread's card opens below its chip, or above when it wouldn't fit; each screenshot is read once a path.
- **Residual risk, recorded**: an external page still shapes the address's path and the tag, role, id and test id tokens; on the user's own page, console messages from a cross-origin frame inside it count as its own text.

## 2026-11-28 — STORY-76 visual review: thumbnails and the thread's card (developer)

- **Thumbnails fill from the top left** (spec change from the visual review of run 46187880912, replacing "contain"): a screenshot larger than its box on either side is shown at `object-fit: cover` anchored top left, so a wide element's start reads at size instead of shrinking to tiny text; one no larger than the box shows whole (`thumbFit`, Thumb.tsx). Composer and thread alike. The journey asserts `cover` where it asserted `contain`.
- **The thread's card opens below its chip, never upward over the message and screenshots it describes**; when it would run past the transcript's foot, the transcript scrolls just enough to show it, never so far that the chip leaves the view (`revealBelow`). The card sits in the transcript's flow under the chip, not floated over what follows, so the transcript's scroll reaches past its foot (CI run 46190328139: a floated card ended the scroll at its own edge and was cut by a fraction of a pixel on every OS). Chosen over a card beside the chip, which would cover the right-aligned screenshots. The composer's card keeps opening above its chip, flipping below where it won't fit.
- **An open card is placed again** on scroll and resize; the thread's card moves with the content it is in, and a resize scrolls to reveal it again.
- **Screens**: feat10-send-thread.png shows the sent message with no card open; feat10-send-thread-card.png shows the open card.

## 2026-11-29 — STORY-40 agents drive the Browser pane (developer)

- **Tools** (ADR 0050): six on the Featra MCP, `browser_open`, `browser_read` (text or tree), `browser_click`, `browser_type`, `browser_screenshot`, `browser_console`. An element is a `ref` from the last tree (`e<backendNodeId>`, valid only in the document it came from) or a CSS selector, never both. No model calls; provider-neutral.
- **Off by default, on per project or per chat**: the project's `browserTools` setting, and a Browser tools switch in a chat's header that overrides it for that chat. The project switch lives in `<dataDir>/project-switches.json` by `projectKey`; the chat switches and the hosts a project always allows in `<dataDir>/browser-agent.json`; none in `.featra/config.yaml`, so a cloned repository or an agent editing the config can't switch them on (a `browserTools: true` there is ignored). Off, the MCP doesn't list the tools at all (a call answers "No such tool"); a switch pushes `tools/list_changed`. Spec change: the MCP's default tool list (stdio.test) no longer has the browser tools.
- **The user's pane**: the agent drives the pane open for the chat's project; with none open, the window opens one on the chat's story and the call waits up to 10 s. Another project's pane is refused. While driving, the pane shows "Agent is using the browser".
- **Pause and hand back**: any user input in the page (Electron `input-event`: mouse down, wheel, keys, touch, gesture scroll) or the pane's address bar, back, forward and reload pauses the agent until Hand back. Paused calls answer "Paused by the user" as a normal result and do nothing. Input during the agent's own action is the agent's. Calls run one at a time per pane.
- **Hosts**: the user's dev server as `isOwnDevPage` reads it, and hosts allowed with their port, open without asking; look-alikes, other ports and userinfo addresses are other hosts. Others are asked on the question card (Allow once, Always allow for the project, Don't allow). The desktop stops every main-frame `will-navigate` and `will-redirect` to a host not allowed while the agent drives and answers `blocked`, so the server asks about the real destination, including redirects and links a click follows (at most three asks a call).
- **Fencing**: page text, tree, console and title are fenced under STORY-76's untrusted label; reads and actions run in the isolated world `featra-agent`; a read spanning a navigation answers "changed".
- **Product questions, recorded**: a chat with no story and no pane gets "no pane"; the driving bar stays until the pane closes (no idle timeout).
- **Review of PR #99** (spec changes):
  - Only the project's own dev servers that Featra runs open unasked; another loopback port is asked about, a dev server the user started outside Featra included (once, then Always allow).
  - Allow once covers that one call: reading the page after an Allow once asks again.
  - Always allow is offered until a project keeps 200 hosts, then only Allow once.
  - Every call but `browser_open` first checks the page the pane shows and answers `blocked` for a host not allowed. Popups (target=\_blank, `window.open`) go through the driver; `did-start-navigation` and `did-navigate` back up `will-navigate`.
  - The page's address is inside the untrusted fence ("Done. The page is now at the address below.", "Screenshot of the page at the address below."); tree lines give the ref before the name.
  - Each page step has a time limit, and the server's drive times out at 60 s, so a hung page frees the pane. User input during a call pauses it between steps; only the agent's own Input sends are its own.
  - Switching a chat's tools off aborts its calls in flight, a host question included, and tells the pane (`browserOff`).
- **Re-review of PR #99** (spec changes):
  - The `browser` ask sends the always-allowed hosts (`allowed`) apart from this call's Allow once hosts (`once`). The pane keeps the always hosts and the project's own dev servers between calls, refreshed by each call; only the once hosts lapse when the call ends. The page's own later navigation on an always-allowed host isn't stopped.
  - Switching off never takes the pane from the user: a paused pane stays paused (Hand back then shows the agent off), and a call under way keeps its guards until it ends, then shows off.
  - The server sends `browserCancel { seq }` when it stops waiting (its 60 s limit, a dropped call, the tools switched off) and stops waiting at once. The host skips a cancelled call that hasn't started and sends nothing more for one under way.
  - An action that runs out of time sends nothing more and answers "The page didn't answer in time.", not "No element matches."
  - The user taking the pane while the agent's page loads answers paused.
  - Switching off in Settings (the project's switch or the app default) ends affected chats' calls like the chat switch. `browserOff` goes only to a project whose chat called the tools.
  - `project-switches.json`: one store per data folder, writes in order; a file that isn't JSON is kept as `.bad`; one that can't be read fails the write.
  - Popups are followed only when the agent driver says so; until it is wired, none is.
  - Own dev servers match by the port the address goes to, the scheme's default included.
  - The host question takes only Allow once, Always allow or Don't allow (`optionsOnly`): no Other box. Full copy: "This project allows 200 hosts, the most it keeps."
  - The chat header switch reads "Browser tools: On" or "Off" (`aria-pressed`, named "Browser tools").
  - The pane wasn't blank while the host question waited: the review shot used the window's capture, which leaves out the pane's own view. The allow-host and switch shots now use `browserShot`, and the journey checks the pane still shows /agent while asking.
- **Final check of PR #99** (spec changes):
  - Main keeps one map of the server's Browser pane asks per server child, and ends them when the child exits; a call that ends removes only its own entry, so a new server's call with the same number stays cancellable.
  - Switched off while the user holds the pane, then on again before Hand back: the pane stays paused, and Hand back gives it to the agent. The server sends `browserOn { dir }` when a chat it stopped after it called is switched on again, for the chat or in Settings.
  - Only Featra's own questions are options-only. An agent's AskUserQuestion can't take the Other box away (`agentQuestions` drops `optionsOnly`).
  - The chat header stays on one row: nothing in it wraps, and only the model and mode give way, cut short with an ellipsis.
  - `project-switches.json`'s store is keyed like a project folder, without case on Windows and macOS. Moving a file that isn't JSON to `.bad` is tried again while Windows holds it.

## 2026-11-30 — STORY-83 the agent bar stays until the turn ends (developer)

- **Finding**: the bar didn't flicker before. After an agent's first call it stayed "driving" until its tools were switched off or the pane closed (ADR 0050: "no idle timeout yet"). What changes for the user is that the bar now clears when the agent's turn ends.
- **Turn end from the session manager**: `ChatManager.onTurnEnd` tells listeners when a chat's turn ends (its `turn-end` event: done, stopped or failed) and when its session ends (`end`, a project closed). The server's browser agent subscribes, so the wiring is tested as it runs. Nothing is inferred from timing.
- **Per project**: the browser agent keeps, per chat, the project its current turn called the tools on. When that turn ends and no other chat's current turn called them on the same project, the server sends `browserDone { dir }` (host-messages). Another chat's turn ending leaves the bar of the chat still driving.
- **The host**: `done(dir)` clears a free, driving pane. A pane busy with a call or paused gets `ended`: a call under way keeps its guards until it ends, then clears; a paused pane stays the user's until Hand back, which then shows off. A new turn's call clears `ended`, so Hand back after it gives the pane to that turn. The guards ask whether the agent drives, so they now run while the bar shows: from the turn's first call until it ends, its waits between calls included (corrected in the review of PR #101).
- **Server restart**: main remembers each project a server child asked to drive and, when the child exits, clears their bars as its turns end with it.
- **Spec changes**:
  - The STORY-40 journey's bar is no longer visible after the agent's turn ends: it now checks the bar during a turn that waits on a question between two browser calls (`drive_browser hold` in fake-agent-browser.mjs) and hidden after. The pause is taken between those calls, the pane stays paused after the turn, and Hand back clears the bar. The driving and paused shots are taken mid-turn.
  - Tools switched off on a paused pane: first kept STORY-40's paused pane during the turn and cleared it only once the turn had ended; asked the Dev Lead. Superseded by the user's decision below.
- **Server send guard**: `main.ts` sends to the host only while `process.connected`. A chat's session ending as the host closes the channel (its turn-end now tells the host) would otherwise raise a closed-channel error.

## 2026-11-30 — STORY-83 review of PR #101 (developer)

- **User's decision, spec change**: switching browser tools off clears the bar at once, a paused pane included, mid-turn too: off means off, and the pane is just the user's. STORY-40's "a paused pane stays paused on off" and its "on again before Hand back gives the pane back" tests are rewritten to it (agent-browser-cancel.test.ts), and the "only once the turn has ended" case is gone. A pane the user takes during a call, then switched off, shows off once the call ends.
- **A call in flight at turn end**: the server sent `browserDone` without waiting for the chat's calls, so a call that reached the host after it (Stop while the pane was opening, or queued) left the bar on "driving", and a background subagent's call after its turn re-added the chat for good, holding back another chat's done. Now a chat holds the bar while its turn runs (`info().running`) or any of its calls is in flight; the done is sent when the last holder of the project lets go, at turn end or at a call's end. Calls aren't aborted at turn end: a background subagent's still need them.
- **Off, turn end, on**: the server forgets a switch-off at turn end, so no `browserOn` came and the host kept `stopped`, and the next turn's Hand back showed off. A call now clears `stopped` and `ended` as it starts, before the paused check.
- **Docs**: the guards run while the bar shows, not only around calls; ADR 0050, the entry above and the card say so.
- **Send guard**: moved to `host-send.ts` (`hostSender`), with a regression test over a real forked child's IPC that fails without it.
- **One bar height**: the paused bar was about 8 px taller (its Hand back button), so the page moved when the user took the pane. Both are 36 px (a compact Hand back); the journey checks the heights match. Driving and paused shots retaken.
- `onTurnEnd` is required of the browser agent's session manager.

## 2026-11-29 — FEAT-21 Whole-app polish shaping (user and dev-lead)

- An Impeccable critique of the whole client (2026-11-29, 21/40) found no chat reading column, raw markdown and tool names, no spacing, type or radius tokens, no button hierarchy, three page layouts and a contradictory status model. The user asked for polish across the whole app, not one surface.
- It is a feature with five vertical-slice stories, not one large story.
- Featra keeps its own look and never copies another ADE's styling. The evidence ladder leads the card pane and the Work row, as Featra's own idea.
- Artifacts and Plugins are hidden from the main navigation until they're built.
- Built right after FEAT-10. STORY-77 comes first; STORY-78 to 81 build on its tokens.
- Stories, in order: STORY-77 Design tokens and a readable chat; STORY-78 One set of buttons, fields and menus; STORY-79 Evidence first on the card; STORY-80 One page layout and no dead ends; STORY-81 Plain language everywhere.

## 2026-11-30 — A standard composer, and FEAT-22 Attachments and dictation (user and dev-lead)

- The composer follows the common ADE layout. One framed box holds the text, with + at its left and the mic and Send (Stop while the agent works) at its right. The model menu, Mode and Role sit small in one row below the box. The model menu shows the model and reasoning level together.
- The layout is polish, so it is STORY-82 in FEAT-21, built right after STORY-77. Attachments and the mic are new capabilities, so they are FEAT-22, built after FEAT-21.
- Dictation uses the operating system's own dictation: no audio recorded by Featra, no download, no model. Linux has none, so the mic isn't shown there.
- STORY-40 browser answers: an agent asking to open a page with no pane open opens one; story agents get the tools from the project setting, with the chat switch able to override it; the "Agent is using the browser" bar stays until the agent's turn ends (STORY-83 in FEAT-10).

## 2026-11-30 — STORY-77 design tokens and a readable chat (developer)

- **Scales** (ADR 0051): spacing on a 4 px grid with 1, 2, 6, 10 and 14 px steps (14 px is the Work grid's gap, which `work-columns.ts` also counts); type 11, 12, 13, 14, 16 and 20 px; line heights 1, 1.25, 1.45 and 1.6; weights 400, 500 and 600; radii 2, 4, 6, 8, 12 px, a pill and a circle. Values off the scale moved to the nearest step: 3 to 4 px and 5 to 6 px radius, 7 and 9 to 8 px, 10 to 12 px radius, 15 to 16 px type, 18 to 16 px spacing and 20 px type, 28 to 24 px.
- A pixel line height that sizes a box (an 18, 20 or 28 px row) stays a length; only unitless ones must be tokens.
- `--on-acc` (white) is the one white outside the palettes: text and icons on the accent, a badge and the close button's red, in both themes.
- **Lint**: `client/test/styles-lint.test.ts` reads the real stylesheets and fails on a raw px padding, margin, gap, font size or radius, a raw white, a numeric weight, a unitless line height, an outline that isn't the focus ring, and a `var()` no stylesheet declares. It found `--muted` (now `--tx3`) and `--work-grid` read without a default (now declared on `.work-list`).
- **Focus**: one `:focus-visible` rule in `base.css` gives every control the 2 px accent ring; the per-control copies are gone. `outline: none` stays only where the ring is drawn elsewhere (a board card's `::after`) or on a container Tab never reaches (the card pane).
- **Composer frame**: `--field-line` (#84848a light, #737379 dark), 3:1 or more on `--bg` and `--side`; `--line` stays for dividers. The composer's top border is gone; it sits in the column.
- **Reading column**: `--read-w` 760 px for the transcript and the composer; the user's messages are at most 85% of it. The log keeps a stable gutter on both sides so the column stays centred.
- **Font**: Inter variable from `@fontsource-variable/inter` (OFL-1.1), bundled by Vite; the OS font is only a fallback. Licence recorded in ADR 0051; listing the client bundle's licences in the app's notices is on the roadmap.
- **Markdown**: `react-markdown` with `remark-gfm`; no raw HTML, no images fetched (alt text instead), only https links, opened in the OS browser. Single tildes aren't strikethrough, so Windows short paths (`RUNNER~1`) stay as written.
- **Brief**: detected by `storyBrief` in work-format, from the same `briefOpening` that `storyFirstMessage` writes, so the two can't drift. Collapsed as "Brief: STORY-N Title".
- **Spec-changed test**: review-screen.test.tsx read `margin-left: 8px` from card-review.css; it now reads `var(--space-2)`, the same 8 px. badge-contrast.test.ts read the first `:root` block of tokens.css, so the scales sit after the palettes; its block reader moved to `test/token-colours.ts`, shared with field-contrast.test.ts.
- **Review fixes (PR #103)**:
  - The lint reads rules, not just lines. It sees the selector, a last declaration with no `;` and capitalised properties, and it flags:
    - a raw rem or em on a scaled property;
    - a raw length in a custom property outside tokens.css (only `--work-grid` is allowed, since it mirrors `WORK_GRID`);
    - a weight or bare line height inside `font`;
    - every spelling of white;
    - `outline: none` and the outline longhands. Only the rules in `OUTLINE_OFF`, each with its reason, may switch the outline off.
  - `styles-geometry.test.ts` works the tokens out, calc and all, and holds the measures the move had shifted: the Work list's caret (−28) and story titles (18), the pane handle, a read-only value, and the segment ring's 1 px offset.
  - The transcript's scrollbar is `--scrollbar-w` (10 px) on every OS, and the composer pads by the log's padding plus it, so the two line up at any width.
  - Table cells keep their words whole, so a wide table scrolls.
  - A reply's headings start at h3, under the page's own.
  - `ExternalLinkContext` has its own module.

## 2026-11-30 — STORY-82 a standard composer (developer)

- **Box**: one framed box (`.composer-box`, `--field-line`, `--radius-xl`) holds the text, then a foot with a slot at each end. Send is a 28 px round icon button (an arrow up, `--accbg`) at the foot's right; while a turn runs, Stop (a square, `--tx` fill) takes its place, the same size. Each has its name and a tooltip above it (`data-tip`). Featra's own look; no other ADE's styling.
- **FEAT-22 slots**: `data-slot="start"` (for +) is empty; `data-slot="end"` holds only Send, and the mic goes before it. No placeholder buttons.
- **Focus**: the box draws the text's ring over its frame (`:has(textarea:focus-visible)`, `--focus-inset`) and carries `data-focus-frame`; the text's own outline is off (a new `OUTLINE_OFF` entry, with its reason). A button in the box carries `data-focus-frame` too, so the journeys read its own ring.
- **Text**: grows with what is typed (`field-sizing: content`), from 3 lines (8 for a story session's draft) to 40% of the window, then scrolls. The hand resize handle is gone; it sat on top of Send.
- **Row**: one line under the box, sharing the column: the model menu, Mode, Role, then the context meter at the end. `white-space: nowrap`; a long name ends in an ellipsis rather than wrapping. A story session's draft-only composer has Discard there instead.
- **Model menu**: one button, "sonnet · high", named "Model: sonnet · high" (it names the effort alone when the provider has no models). Its menu, "Model and effort", lists the provider's models, then its effort levels in their own labelled section; each item changes one setting (`chat.configure` gets one key). The section is called Effort, as everywhere else in the app (the header, Settings > Roles). Provider-neutral: the lists and names are the provider's, as before.
- **Menus**: Mode and Role are `MenuButton` menus with radio items, not `Dropdown` list boxes, so all three behave alike and a menu can have sections. `MenuNode` gains a `group` kind (`role="group"` with a visible heading); its items are part of the menu for the arrow keys, Home and End. The row's menus open upward (`.menu.up`). Same behaviour as before: Role only when the chat's agent has another role, full access only for a chat that started in it, a refused change keeps the setting and says why.
- **Spec-changed tests**: `chat-composer.test.tsx` and `composer.spec.ts` pick from menus (`menuitemradio`, was `option`), and effort from the model menu; the model and effort are read from one button, "Model: <model> · <effort>" (were two). `field-contrast.test.ts` reads the frame from `.composer-box` (was the textarea) and checks the text has none; `readable-chat.spec.ts` measures the box's border. `project-menu.test.ts`'s `shape` helper names the new node kind (type only).

## 2026-11-30 — STORY-82 review fixes (developer)

- **Labels**: each composer choice has a `value` (the provider's own name, which a turn starts with) and a `label` (what is shown, sentence case). The provider's adapter owns both (`claude-controls.ts`): models Default, Sonnet, Opus, Haiku, Sonnet 1M, Opus 1M; efforts Low to Max; modes Ask, Accept edits, Plan, Auto, Don't ask, Bypass permissions. A name with no label, like a role's own model, shows as itself. The row reads "Opus · High" and "Ask", and the chat header uses the same labels (`labelOf`). Replaces the earlier "provider's own names" note, which was not a user or Dev Lead decision.
- **Focus after Send**: sending from the button puts focus back in the text, so the user keeps typing. Send and Stop are keyed buttons, so Stop never inherits Send's focus or a press that began on Send. Regression test first failed.
- **Menu keys**: Up on a menu's button opens it on its last item; a radio menu that opts in (`openOnChecked`) opens on its checked item. The composer's menus opt in.
- **Focus frame**: only the text carries `data-focus-frame`, and its value is the selector of the wrapper whose ring shows (`.composer-box`). Buttons show their own ring with no marker, so FEAT-22's + and mic need none.
- **CSS**: the composer's rules live in `composer.css`; one shared `[data-tip]` tooltip rule (`tooltip.css`, below by default, `tip-above` and `tip-end` variants, also on `:focus-visible`) replaces the title bar's and the chat list's copies.
- **ADR 0052** records the standard composer; ADR 0051 is amended to point to it.

## 2026-11-30 — STORY-78 one set of buttons, fields and menus (developer)

- **Button**: `Button` is every action button.
  - Variants: primary, secondary (the default), ghost and danger.
  - Sizes: md is 32 px (dialogs, forms, pages); sm is 28 px (rows, the card pane, toolbars). A docked pane passes sm down (`ButtonSizeContext`).
  - The old faces are gone: `.btn`, `review-draft`, `browser-button` and `card-close`.
  - The variant and size names, and the raw-button kinds, live in `src/controls.ts` (`@featra/client/controls`). Tests and journeys import them.
- **Raw buttons**: a raw `<button>` is allowed only as a control of its own kind, named in `data-control`: row, disclosure, nav, link, thumb, chip, inline-text, menuitem, menu, switch or dropdown.
- **Primary and danger**:
  - Each `data-actions` group has one primary at most. Accept, Merge, Approve, Send, Create and Start are primary.
  - Abandon, Discard card and Reject's Delete are danger. Reject's own button stays secondary; its confirmation asks first, as before.
  - **Merge beside Accept is secondary** (row, card pane, chat), so Accept stays the one primary. Merge alone is primary. This is a developer call; the Dev Lead is asked to confirm it.
- **Dropdown**: every native select is now Featra's `Dropdown`:
  - the bug's Place it and Suspected cause;
  - Send to;
  - the browser's Device, a compact list with Custom and Presets headings.

  Each keeps its options, value and label. A form's field (`labelledBy`) is named by its label and then its choice. Typeahead moves to the next choice that starts with a typed letter.

- **Fields**:
  - `.text-field` and `.dropdown-button` share one rule per state in `fields.css`: rest, hover, focus, disabled and error.
  - Toolbar fields are `.text-field.sm` (28 px).
  - Inline text, Send back's reason, the annotation comment and New role's name are now text fields.
  - Only the composer and the segmented control frame their own.
- **Tooltips**:
  - An icon-only Button requires a `label`, which is its name and its tooltip.
  - `shortcut` adds the keys to the tooltip and sets `aria-keyshortcuts`: the title bar's sidebar toggle shows "Toggle sidebar Ctrl+B", and New chat its keys.
  - Allow for chat keeps its native `title` (the rule it covers), as its test expects.
- **Primary contrast**: the primary fill meets 3:1 on the window, sidebar, rows and dialogs in both themes (`primary-contrast.test.ts`). This was carried over from the STORY-82 review.
- **Spec-changed tests**: these tests change because the spec changed.
  - Choosing from a dropdown:
    - `file-bug`, `browser-pane`, `browser-pane-states`, `send-annotations` and `browser-steps`/`send-steps` choose from the Dropdown, by click or keys. They read `data-value`, where they read a select's value before.
    - The e2e specs `file-bug`, `browser-pane`, `annotate-pages` and `send-annotations` do the same (`e2e/dropdown.ts`).
    - `file-bug.test` lists the card's buttons with the place's dropdown first.
  - Variants and classes:
    - `browser-annotate` expects Discard to be danger.
    - `review-screen` reads Back's `.button` rule; the `review-draft` margin checks went with that class.
    - `standard-composer` expects Send's class `button icon composer-send tip-above tip-end` and the primary variant.
    - `chat-draft` looks for Review draft by its name.
  - Heights in `work-layout.spec`:
    - the row's line of marks is at most 28 px (was 22);
    - New bug is 28 px beside the 24 px chips (was one 24 px height for both).
- **Found by the journey's first CI run** (on all three systems), and fixed at the root:
  - Settings' Save (Checks and Proof) was a primary in no action group. Every primary now sits in a marked group: Save, project setup, roles, New role and Send to. The source scan now fails on a source that draws a primary with no group; the check failed on the old Checks source first.
  - The Browser pane's agent bar grew from 36 to 37 px when Hand back showed (its 28 px Button plus the bar's 4 px padding). The bar keeps 36 px with no padding above or below, so it is one height driving or paused (STORY-83).
  - A story's line of session, actions and PR wrapped at 1280 px with the card pane open, about 1 px over. A small Button's padding is 8 px a side (was 10), which gives the line room.
  - On the second run, the dark contrast check on macOS sampled a title bar icon at 2.31:1, part-way through a colour transition. The title bar's buttons never faded before; the new Button did. A Button now changes its colours at once (no transition), and the source scan fails on a transition in button.css; the check failed before the change.
  - The same run's Windows failures (`projects-need-you` waiting on the Inbox list, `shell` and `tray` hanging on a hidden window) are the known Windows shapes (BUG-50, the BUG-27 tray family). Nothing in this story touches them; they get the one rerun.
- **Review fixes (PR #105)**:
  - Every Delete and Discard is danger; `link` is navigation only (Confirm, Reset and Use this are ghost sm Buttons). A feature's Start is primary; a story row's Start is secondary.
  - Dark `--accbg-hover` is #3a6af5, more saturated at the rest fill's luminance: white needs 4.5:1 and the menu 3:1, a window of about 0.172 to 0.183 in luminance. The suggested #5577e6 gives white 4.06:1.
  - The Dropdown works as a native select: a 500 ms typed word, a repeated letter cycles, typing, Home and End change it while closed; Choose… for a missing value; `invalid`; a list at most min(480px, 90vw) that opens upward without room.
  - The one-primary check reads the parsed JSX with vite's `parseAst` (`test/primary-groups.ts`): per group, a run-time variant counts, and two primaries share a group only when one shows if X and the other unless X. Merge stays secondary beside Accept and primary alone (Dev Lead).
  - New project, Open folder and Settings show their shortcuts. The Work toolbar is one 28 px height.

## 2026-11-30 — STORY-79 evidence first on the card (developer)

- **Where it is worked out**: the ladder, each criterion's standing and the gaps come from work-format (`evidence-ladder.ts`) on the server, through `buildCardView` and `buildWorkList`. The client only draws them. The tone of a state is presentation, in work-format's tone map (`status-tones.ts`). ADR 0054.
- **Each step by its own mark**: a step is held only by its own mark (ADR 0004). A Verified story whose session never reported shows Reported unheld. The level is the highest step held.
- **Every tick without a pass is Reported**: the card doesn't record who ticked a criterion, so any tick without a passing linked test is a claim. The count is of proven criteria ("0 of 2 proven").
- **Gaps only in review**: a story or bug in In Review or Acceptance says what each missing step needs.
  - Run checks and Create PR are buttons in the gap. They call the same bridge calls as the Checks and PR sections, whose own buttons stay.
  - Accept and Send back point to the action bar and aren't drawn twice.
- **One bar**: main action, then the draft's review or a feature's Start, then the story's agent, Preview, Browser and Review, then More.
  - More holds Hold (a check item) and Abandon… (a danger item). Abandon's question and outcome show under the bar, and focus comes back to More.
  - The design review stays its own block. The row keeps its Hold button.
- **Tones**: one token and one meaning each (done, review, active, attention, failed, idle, cancelled). `tones.css` is the only place a tone's colour is set.
  - Active is a new teal `--active`, so in progress is no longer the warning colour.
  - A merged PR is done green, no longer purple. Cancelled has its own `--cancel`.
  - Dark `--tx3` is #8e8e94 (was #8a8a90), so idle text meets 4.5:1 on a row (it was 4.40).
- **PR beside the stage**: a story Featra merged shows a stale open PR as merged, on the card and the row. A PR merged, closed or still open against the stage keeps its state, and the card says why in one line.
- **Found while building**:
  - A criterion's line carried the class `ac-reported`, the same class as its Reported word, so the whole line would have taken the attention tone. It now says its standing in `data-standing`.
  - A doc comment had a vertical tab where a backtick-quoted word was, written through PowerShell's escape. Fixed.
- **Spec-changed tests**:
  - `proof-run.test` expects `standing: "proven"` on a criterion's view.
  - `card-pane.test`'s count is "0 of 2 proven" (was "1 of 2 done").
  - `work-list.test`'s story title cell begins with the ladder's screen-reader text.
  - `hold-story.test` and `abandon-story.test` work the card's Hold and Abandon through More; focus comes back to More.
  - `e2e/hold-story`, `e2e/abandon-story` do the same; `e2e/work-layout` measures the ladder (`.ladder`, was `.ev`).
- **Open for the Dev Lead**:
  - Should a gap for a missing evidence file (the agent's screenshot or log) be added, and what supplies it?
  - In In Review (not Acceptance), a Proven gap with no linked test has no action: Send back is only offered in Acceptance.
  - Should a feature's Start be the bar's primary when the feature has no review yet?
  - A PR merged outside Featra: say it (as now), or offer to record the story merged?
  - Run checks and Create PR show both in the gap and in their sections. Keep both, or only the gap's?

## 2026-11-30 — STORY-79 review fixes (developer)

- **Answers from the review**: a gap needs no missing-evidence-file step; in In Review the Proven gap offers Send back only where the card can send back; a feature's Start is the bar's primary; no new action for a PR merged outside Featra (a retry is on the roadmap).
- **Cumulative ladder**: supersedes "each step by its own mark". The level is the highest step marked and every step up to it is held, so a Verified story reads Reported too. ADR 0054 updated.
- **One action, one place, one busy state**: while a gap offers Run checks or Create PR, the Checks or PR section leaves out its own button; both share one `useAction`, so a run in flight can't be started twice. Supersedes "whose own buttons stay".
- **Hold in More** is disabled while its turn is in flight (a check item can be disabled now); the card's header says Held beside the stage.
- **Tones**: every fixed status colour goes through `tones.css` (an element listed under its tone, drawn with `var(--tone)`). `tone-colours.test` scans every client sheet; the exceptions are error messages, form validation and destructive actions, each with a reason. The Review badge keeps `--warn` (STORY-8 ruling 9) through the attention tone.
- **Header**: the title rendered at body size because `button.inline-text { font: inherit }` outranked `.card-title`; the rule is `.inline-text.card-title` now. The agent and model sit on a line under the title, out of the bar. The ladder keeps to one line, a long check command wraps, and the pane never scrolls sideways; the e2e journey measures all three.
- **Row ladder**: the row's open button is described by the ladder's text (steps held and the proven count); the Reported pip is square.
- **Copy**: one full stop on a checks-idle reason; CI-mode Verified says passing checks are being recorded; a read-only card's gaps name no action.
- **Found in CI**: at the app's minimum size the one-line ladder overflowed the card (e2e/card-pane); each step's label now gives way with an ellipsis. e2e/local-checks reruns through the gap's Run checks (spec change).

## 2026-12-01 — STORY-80: one page layout and no dead ends (developer)

- **One page** (ADR 0055): `Page` and `PageHeader` (components/Page.tsx, styles/page.css) are the one frame for Setup, Settings, Review and the Inbox: one centred column of `--page-w` (920px), and one header with a title, an optional description and optional actions. Settings' list of pages sits inside that column as a grid, so every page has the same left edge and width. Work and the board stay full width. Each area's own column (`.settings`, `.setup-page`, `.review-screen`, `.inbox` widths and centring) is gone.
- **Inbox**: the page header with "n waiting" as its description; when empty, the Inbox icon, "Nothing is waiting for you." and "Questions and approvals from your agents show up here." No illustration. Rows got more padding.
- **Artifacts and Plugins**: hidden from the sidebar and the Go menu by `inNav: false` in views.ts; their views and placeholders stay. ROADMAP.md says they return when built.
- **Settings saves itself**: every text field is an `AutoSaveText`, which saves on blur or Enter when its trimmed text changed, never per keystroke. A quiet "Saved" shows under it; a refused save shows why under it and keeps the text. Escape reverts. The Checks and Proof sections lost their Save button; a proposal's "Use this" fills the field and focuses it. The PR refresh minutes use the same field, with its range check before anything is sent. Every validation and confirmation stays (a changed command still waits for Confirm).
- **Dark screenshots**: `uxShot` and `browserShot` take each screen again with the dark theme emulated, as `<name>-dark`, so every journey's screens come in both themes. The card-evidence and controls journeys drop their own theme loop and the `-light` suffix: their shots are `feat21-card-evidence-<state>` and `-dark`, `feat21-controls-<surface>` and `-dark`. New: `feat21-page-{inbox,settings,setup,review}` and their `-dark`.
- **Found while building**:
  - oxlint's react(refs) rule flags a ref read in a callback handed to children during render; `AutoSaveText` focuses its input by id for "Use this".
  - Found by the e2e on Ubuntu: a long Settings page's scrollbar moved its centred column 7px left of the Inbox's. `.page` keeps its scrollbar's gutter on both edges (`scrollbar-gutter: stable both-edges`), so every page has one left edge; `page-layout.test` holds it.
  - A refused save's note (`controls.css .field-error`) is drawn in `--bad`: listed in `tone-colours.test` as a form's validation, as the dialog's and a field's own are.
- **Spec-changed tests**:
  - The sidebar and Go menu lists drop Artifacts and Plugins: harness `ENTRIES`, `app.test`, `menu.test`, `menu-commands.test`, `e2e/shell`, `e2e/contrast`, `e2e/menu` (Plugins' check became Settings by Ctrl+,).
  - `app.test`'s placeholder loop went: no placeholder is reachable from the navigation now.
  - `SettingsView.test` finds the header as `.page-header`.
  - `ProjectChecks.test`, `ProjectProof.test` save by leaving the field or Enter, not Save; "Saved" is scoped to its field.
  - `e2e/card-evidence`, `e2e/ci-proven`, `e2e/local-checks` and `proof-setup.ts` press Enter in the field instead of Save.
- **PR #107 review (Opus review and the Dev Lead's screenshot review)**, each bug with a regression test that failed first:
  - A refused field save blanked its section: the bridges answer a refusal with an empty view. Checks, Proof and Pull requests now use `settings/use-section.ts`, which keeps the last good view, leaves the typed text and shows why beside the field (`field-save-refused.test`, through the real `serverChecks`). A field's save changes only its own note; an error over the section stays.
  - `AutoSaveText` saves one at a time: an edit or a "Use this" made while a save is on its way is saved once it answers, and an answer never overwrites newer text. A pending edit is saved on unmount, `beforeunload` and `pagehide`. A value changed from outside clears a stale refusal and `aria-invalid`, but never replaces newer typed text. Each field keeps one always-present, empty `role="status"` and fills it (`auto-save-timing.test`).
  - Roles' name and prompt are `AutoSaveText` (the prompt `multiline`: Enter is a new line, Ctrl+Enter saves), not `InlineText`: same behaviour, one implementation.
  - `--control-h` (32px, tokens.css) is the one control height: buttons, fields and dropdowns, and the page header's min-height.
  - Review's Back is `PageHeader`'s `lead`, on the title's row, not a row of its own above it; `feat21-page-review` is retaken.
  - AC5 is enforced: once a light screen is taken a failed dark capture fails the test (`inDark` throws, after putting the theme back), and the e2e teardown fails if a light screen has no `-dark` twin (`ux-shot.test`).
  - `page-layout.test`: Artifacts' and Plugins' views render directly, and the no-Save check covers any commit-style button (Save, Apply, Update, Confirm, Submit, OK, Done) with Confirm for a changed command as the one listed exception.
  - Spec-changed tests: `RolesPage.test`, `RolesPageEdit.test` and `e2e/roles` (the prompt and name are fields, no Prompt or Name button); `auto-save-text.test` (the status is always present, empty until Saved); `review-screen.test` and `page-layout.test` (Back inside the page header).

## 2026-12-01 — STORY-81: plain language everywhere (developer)

- **Tool labels** (ADR 0056): one pure, provider-neutral mapping in work-format, `toolLabel(name, input)`, gives what a call did ("Read app.ts", "Ran tests", "Updated STORY-12") and what it asks ("Run tests"). `baseToolName` strips any provider's server prefix, so `mcp__featra__update_card` reads as Featra's own tool. A command reads by what it does (tests, installs, checks, a build), else "Ran a command". An unknown tool reads in words from its name ("Created issue"), else "Used <name>". The chat's rows, the approval prompt's label, the Inbox and the desktop notification all use it. An open row shows the raw tool name, its input and result.
- **Runs fold**: two or more finished, successful calls of one group in a row (read, edit, write, search, web) read as one line, "Read 3 files", which opens to each row. Failed, waiting, running and commands never fold.
- **Hidden detail** (ADR 0056): `shownText` leaves out front matter, session ids, temp paths, and a worktree's prefix (the path inside the story's folder stays). A reply and a card's story and notes show what's left; a Details disclosure (`MoreDetails`, styled as Thinking) shows the text as written. The editor edits the text as written.
- **Product words**: merge notes say "bring it up to date with GitHub", "send it to GitHub" and "switch the project to"; worktrees are "the story's folder" or "the story's branch"; Settings says "Give each story its own folder"; PR hints say "merge into the feature" and "merge into main". `plain-words.test` reads every copy object the UI shows and fails on a git command or git word.
- **Evidence words**: one definition each in `EVIDENCE_WORDS` (evidence-ladder.ts), shown by the shared `[data-tip]` tooltip on the ladder's steps and on Reported, Held and Merged (`EvidenceWord`), which carry a dotted underline. The Reported tip replaced card-evidence's own `reportedTip`. Hover-only on the inline words: they aren't focusable controls, and the ladder's steps already say their state to a screen reader.
- **Minor list**:
  - Work: a story's title, a feature's and an epic's, and a status label carry their whole text as `title`, so a cut-short one reads whole on hover (the cells clip, so the `[data-tip]` tooltip, drawn inside its anchor, can't be used there).
  - "0 of 0": `progressLabel` says "No stories yet" (tasks, features) when there is nothing to count, and `Progress` draws no bar.
  - Review's heading is "FEAT-2 Delegation": the page is named "Review FEAT-2", so the heading no longer says Review again.
  - Back is a ghost, small button with its arrow, set back by its padding so the arrow lines up with the page's edge.
  - Menus: the item under the pointer is filled; one reached from the keyboard has the focus ring alone (`.mi:focus:not(:focus-visible)`), so the switcher's open menu never shows a ring on a fill.
- **E2E**: `plain-language.spec.ts` with a new fake turn (`fake-agent-plain.mjs`, routed on "plain words"). New shots `feat21-plain-chat-tools` and `feat21-plain-evidence-tip` (and `-dark`); `feat21-page-review` and the Work shots are retaken by their journeys.
- **"Tool said:"** only appears in e2e fake agents' own text, never in the app, so it was left alone.
- **Spec-changed tests**: the chat's tool rows and approval names (`chat`, `chat-approvals`, `chat-questions`, `story-approval`, `inbox` and their e2e, plus `nested-subagents`, `projects-need-you`, `taskbar-badge`), the notifier's body (`notifier`, `notifier-request`, `e2e/inbox`), the worktree and check-out wording (`card-view`, `owner-copies`, `ownership`, `work-list`, `abandon`, `SettingsView`, `work-list`, server `card-actions`, `copy-actions`, `feature-start`, `work-scan-unread`, `work-scan`, `ws-work`, `draft-review-scope`, e2e `card-pane`, `work-list`), the Reported tip (`card-evidence`), `rollup` ("No tasks yet") and the review heading (`review-screen`, e2e `one-page-layout`, `review-feature`, `approve-feature`).
- **Review fixes (PR #108)**: a command's label comes from the program that runs (`command-kind.ts`), not a word anywhere in it; `shownText` changes only what it takes out and never code, counts a YAML block as front matter only at the start, in a yaml fence or with a card's keys, and takes a session id only where "session" names it; a story's notice, a question, an asked action and a logged entry go through it too; Allow for this chat names an MCP tool in words; `plain-words.test` now finds every copy table in the source (ROW_COPY, BROWSER_AGENT_COPY, DETAILS_COPY and CONTAINER_STATUS_LABELS were missed before), with an allowlist for the agents' tables, and the git words left in merge, PR, spawn, draft and preview notes were reworded; the shared tooltip is placed to stay inside its scroll container (`tip-placement.ts`); tool rows are quiet (regular weight, secondary colour, no frame) except a call waiting on the user and a question.
- **Spec-changed tests (review)**: the session-id cases in `hidden-detail` ("Started session for you.", "Resumed (session id: …)."), `claude-rules` and `chat-rules` (rules name an MCP tool in words), the plain-chat reply fixture and `fake-agent-plain` (the id is labelled "session id"), and the reworded notes: work-format `abandon`, `story-hold`; client `abandon-story`, `draft-review`, `merge-story`; mcp `request-merge`; server `draft-review-branches`, `draft-review-reject`, `draft-writer-safe`, `feature-start-refusals`, `story-checks-linked`, `story-merge-github`, `story-merge-local`, `story-prs-open`, `story-spawn-edge`.

## 2026-12-01 — STORY-86: answer a question from the chat list (developer)

- **Where the question comes from** (ADR 0057): the chat list reads pending questions from the Inbox hub, watched at no wait for the open project, only while a chat in the list waits on a question. Approvals are left out: a tool approval is not a question. No server change.
- **One answer path**: the card sends the chat's own `chat.answer`, with answers built by `answersOf`, moved from the chat's QuestionCard into `work-format/questions.ts` so both build them alike. The agent, the Inbox and the waiting dot see the same answer from the chat, the Inbox or the list.
- **What the card offers**: a single question with a choice of one shows its options as small buttons (the option's description is its tooltip), and a reply box (Enter sends, a blank reply sends nothing) unless the question takes only its options. Several questions or a choice of several show the questions and Open chat. The question goes through `shownText`.
- **When it shows**: after the pointer rests 400 ms on the row (a pass over the list opens nothing), or at once on keyboard focus; a press on the row opens the chat, not the card. It closes on Escape, when focus leaves the row and its card, 200 ms after the pointer leaves both (not while a reply is being typed), and after an answer. Focus returns to the row. One card at a time. A refused answer keeps the card open and says why.
- **Look**: fixed beside the sidebar, level with the row, kept inside the window (`popoverPlace` in `tip-placement.ts`); the menus' surface, frame, shadow and radius tokens; shared Button and text field. Featra's own look.
- **Copy**: "Question from <chat>" names the card for screen readers; "Reply" and "Open chat".
- **E2E**: `answer-from-chat-list.spec.ts`, with the fake agent's new "one question" turn (the choice of one alone). New shot `feat21-hover-answer` (and `-dark`).
- **Review fixes (PR #109)**: the open delay and the close grace are separate timers, each for one chat, so a card no longer stays open after the pointer crosses other rows; the card closes, with focus back on its row, when its chat no longer has the question, and doesn't open by itself for the next (the card is keyed by the question); Escape closes an open card from anywhere (WCAG 1.4.13), kept from the rest of the app only when focus is in the row or card; a slow answer closes only its own chat's card, and moves focus only from the card or the page; the card is placed again on window resize and closes when the sidebar scrolls; the label chip in the card takes `--menu-hover`, which stands out on `--menu` in both themes; the question's label and words are one component (`QuestionWords`), shared with the chat's card.
- **Keyboard (the Dev Lead's decision)**: Tab goes row to row. A row still opens its card on focus and is described by the question (`aria-describedby`); the card's controls stay out of the tab order until ArrowRight on the row enters it (Enter opens the chat). Escape in the card goes back to the row.
- **Spec-changed tests (review)**: AC5's keyboard test enters the card with ArrowRight instead of Tab, in the component test and the e2e.

## 2026-12-02 — STORY-84: attach images and files (developer)

- **Storage** (ADR 0058): each attached file is saved by the desktop into `<userData>/attachments/<uuid>/<safe name>`, the folder ADR 0049's screenshots use (7-day sweep). Never into a project or its `.featra`. A picked or dropped file is copied; a pasted one is written from its bytes.
- **Paths**: the window never names one. + asks main for the system picker; a dropped file's path comes from preload (`webUtils.getPathForFile`); a pasted file sends its bytes; a file over 32 MB sends only its size and first bytes so it is refused without being read. Main checks every request and answers only Featra's windows. The server reads only inside the attachments folder, by real path.
- **Limits, and where they come from**: the provider's adapter declares them (`CLAUDE_ATTACHMENTS`): image, PDF and text up to 32 MB each (the Messages API's request limit; Claude Code's Read takes only those kinds). Images within `CLAUDE_IMAGES` (ADR 0049: 3.75 MB, 2000 px a side past 20 images, 20 a message) go as image blocks; the rest are read at their path. 50 files a message is Featra's own bound. The composer checks before Send, the server again at Send.
- **Sending**: images as the provider's image blocks; every file named in an attachments block (fenced JSON: name, path, kind, attached) joined with the annotations' details block in one text block; the agent may read the attachments folder (`additionalDirectories`). A resumed session reads the files back from that block.
- **UI**: + is a ghost Button in the box's start slot (ADR 0052); chips above the text in the box (thumbnail or file icon, name with ellipsis, Remove); refusals as a short alert. In the thread, an image thumbnail opens in the shared Dialog (`ImageViewer`, now also used by evidence), Escape closes it and focus returns.
- **Spec-changed tests**: STORY-82's e2e (`standard-composer.spec.ts`) said Send is the only button in the box and that Tab from the text reaches Send; + now fills the left slot STORY-82 kept for it, so the box has two buttons and Tab reaches + before Send.
- **Open question for the Dev Lead**: a large image is read at its path rather than downscaled to go as an image; downscaling would need an image library in the desktop. Answered below.
- **Larger images scaled down (the user's decision, 2026-12-02; ADR 0058)**: an image over the chat's fit (Claude: 2000 px a side, 3.75 MB; `AttachmentRules.image`) gets a copy scaled down on the user's machine with Electron's `nativeImage` (no new dependency, no network, no tokens), saved in `<uuid>/scaled/<name>`: longest side to the fit, PNG if small enough, else JPEG 85 or 70, then a quarter smaller a step until it fits. The server sends that copy as the image under the original's path; the thread keeps the original. The composer passes the fit with each pick or add.
- **Review fixes (PR #111)**: the attachments folder is read-only for the agent (a PreToolUse hook allows Read/Glob/Grep there and denies Write/Edit/MultiEdit/NotebookEdit, instead of `additionalDirectories`, which let Accept edits write there); an image is sized from its first 256 KB and only the images sent are read whole; Send touches each file's folder so the sweep spares a draft's or a queued turn's files, and a swept file is refused by its name; the sweep runs once a batch; a bad request is refused on its own; a picked path is `stat`ed before it is opened; `safeFileName` prefixes reserved Windows names and strips format characters; `ATTACHMENT_MAX_BYTES` is now `FEATRA_FILE_MAX_BYTES`, named as Featra's own bound; composer chips show whenever the draft has files, an unreadable image shows a file icon (composer) or a file chip (thread); two attaches that finish together both land (the add and the 50-file check run in the draft's updater); refusals are keyed by a counter; the image viewer makes the app behind it inert; `fromOurWindow` is shared (`our-window.ts`).
- **Thread layout (screenshot review S1)**: a message's images sit on their own row above its other files, both at the message's end. The composer's chips stay in one row: they are all one height, so a mixed row isn't ragged.
- **Bubble width (screenshot review S2)**: the box holding a message with files or screenshots spans the column, so the bubble keeps the 85% of the column a plain message has; the rows under it take the same share. Before, the box was itself 85% and shrank to what it held, so the bubble's 85% was of that and short text wrapped.
- **Spec-changed tests (review)**: `ws-chat-attachments.test.ts` no longer expects `additionalDirectories` (the folder is readable through the hook); `readAttachRequests`' test refuses each bad request on its own instead of the whole list; AC4's component test and the e2e find the images in their own list (`Images`), above the files (`Attachments`); the e2e's pasted image is 2400 px wide, so it proves the scaled copy goes as the image.

## 2026-12-02 — STORY-85: dictate a message (developer)

- **The OS's dictation, per OS** (ADR 0059, the user's decision of 2026-11-30): macOS lets an app start Dictation, so the mic sends `startDictation:` to the focused text view (`Menu.sendActionToFirstResponder`, the Edit menu's Start Dictation action). Windows documents no way for an app to open voice typing; faking Win+H with `SendInput` was rejected (native code or input injection, undocumented), so on Windows the mic shows "Press Win+H to dictate". Linux has no built-in dictation and a browser tab can't reach the OS's, so neither has a mic.
- **One rule, one seam**: `dictationWay(platform)` in `packages/client/src/dictation.ts` decides per OS; preload offers `bridge.dictation` only where there is a way; desktop main's `startDictation(os)` is the only platform call, asked for over `dictation:start` and answered only for Featra's windows. In an e2e run main records the action instead of sending it.
- **The mic**: a ghost icon Button ("Dictate", tooltip above) in the box's end slot before Send. A click focuses the box first, keeping the cursor, then starts dictation or shows the line beside the mic, small, in a polite live region (not `role="status"`: the chat's full-access warning is its one status, and roles.spec found two), cut with an ellipsis; the line goes once the text changes or on Send. Dictated words arrive as typed input, so nothing is sent until Send.
- **Never hearing the user**: the window's session now refuses the `media` permission, and a unit test keeps audio capture and speech APIs out of the window and desktop sources.
- **E2E**: `dictate.spec.ts` runs each CI OS's own path (macOS starts, Windows hints, Linux has none). New shots `feat22-dictate-composer` (Windows, macOS) and `feat22-dictate-hint` (Windows), each with `-dark`.
- **Spec-changed tests**: STORY-82's `standard-composer.spec.ts` counted two buttons in the box and had Tab go from + to Send; where the OS has dictation the mic is a third button, between + and Send.
- **Review fixes (PR #112)**: on macOS the mic still sends `startDictation:` and also shows "Dictation off? Turn it on in Keyboard settings", since Featra can't see whether Dictation started and nobody here has a Mac to check (ADR 0059 notes it unverified); `registerDictationIpc` takes the OS, the sender check and the send call, each tested, and `dictationSender` picks the OS or the e2e recorder; the window's session also refuses `media` on permission checks; each click puts the line in anew so it is read out again, and its title holds it whole; the e2e states each OS's expected behaviour in literals. A full permission allowlist for the window went to ROADMAP.md.

## 2026-12-03 — Plain-language changelogs (the user)

- **No story titles in changelogs**: release notes and changelogs say in plain words what was added, changed, fixed or removed, grouped under those headings, with no card titles, ids or PR numbers. The v0.1.0-rc.2 notes were rewritten that way on GitHub.
- **Written per story**: each story's developer adds its line to CHANGELOG.md's Unreleased section, checked at review; release notes are built from that section. Featra calls no model for it.
- **Featra's own rule too**: the Developer and Dev Lead role presets carry it, and new projects get a CHANGELOG.md. Shaped as FEAT-23 (STORY-87, STORY-88).

## 2026-12-03 — STORY-87: release notes in plain language (developer)

- **The changelog is the source of release notes** (ADR 0060): `CHANGELOG.md` at the root, Keep a Changelog's shape (`## [Unreleased]`, `## [<version>] - <date>`, `### Added`/`Changed`/`Fixed`/`Removed`, empty groups left out), seeded with v0.1.0-rc.2's published changes. The rules live in `packages/work-format/src/changelog.ts`, which imports nothing so `node tooling/release/*.ts` runs it without an install; STORY-88 reuses it. `tooling/tsconfig.json`'s `rootDir` is now the repo root so tooling can import it.
- **The version is cut in the version-bump PR**: `pnpm release:cut <version>` sets `apps/desktop/package.json`'s version and moves Unreleased under `## [<version>] - <today, UTC>`, failing with "The changelog needs entries…" when Unreleased is empty. It accepts any SemVer version, since the next releases are named 0.1.0-alpha.N after 0.1.0-rc.2 and SemVer sorts alpha first. The workflow never writes to main.
- **Plan checks the changelog before building**: a pushed tag whose version has no section (not cut), a changelog with no entries, or an entry with a card id or PR number fails Plan. A dry run before the cut lists Unreleased; once cut, the version's own section.
- **The check runs in the gate**: a work-format unit test checks the repo's own `CHANGELOG.md`, so the content gate (Markdown-only commits) runs it too. It fails `EPIC-`/`FEAT-`/`STORY-`/`BUG-` ids (any case) and PR numbers (`#114`, `PR 114`, `pull request 114`), headings outside the four groups, loose lines, an undated version and a missing or repeated section.
- **For testers is now built**: the v0.1.0-rc.2 notes' For testers section was written by hand on GitHub; the notes now build it, linking `docs/testers.md` at the tag and the repo's Issues page.
- **Spec-changed tests**: STORY-65's merge-commit tests (`mergedPullRequests`, the PR-title notes and the local-merge listing) went with the code they tested; the notes job's tag, hook-variable and installer tests now assert "What's new since" instead of "Changes since".

## 2026-12-03 — STORY-87: review fixes and the alpha naming

- **The builds after 0.1.0-rc.2 are 0.2.0-alpha.N** (the user's call), starting at v0.2.0-alpha.1, not 0.1.0-alpha.N, which SemVer sorts before rc.2. SemVer tag order stays the order of release, so `previousTag` is unchanged: v0.2.0-alpha.1's notes say what's new since v0.1.0-rc.2. This replaces the 0.1.0-alpha.N naming in the entry above; `release:cut` still accepts any SemVer version.
- **A full release lists everything since the last full release** (keeping 2026-11-19's rule): its notes combine its own section with its pre-releases' sections since the last full release, under each group. A pre-release lists only its own section.
- **A dry run prefers Unreleased** while it has entries, and falls back to the version's section once the cut has emptied it (as docs/releasing.md and ADR 0060 say). The earlier "a dry run of a cut version lists its section" test changed with the spec.
- **The cut refuses a changelog it can't read whole**: any check problem fails `release:cut` with each line named, since writing the changelog back would drop the line. It writes neither file unless it can write both.
- **One line per entry**: a wrapped or indented line, a nested list, an empty entry or an indented heading is a check problem, not read, so the gate's round-trip test means something. The "joins wrapped lines" parse test changed with the spec.
- **A wider id/PR check**: card ids as `STORY-87`, `story_87` or `STORY 87` (capitals only for the spaced form, so "a bug 2 people hit" passes); `#114` but not a colour like `#000000`; `PR-115`, `PR #115`, `GH-115`, `/pull/115`, `/issues/3`. The message says "a pull request or issue number". Plan reads the app's version and the changelog from its working folder (the checkout's root), so its failures are tested on made-up repositories.

## 2026-12-03 — BUG-46: the card index stops blocking the server (developer)

- **Cause**: the SQLite card index is written synchronously on the server's event loop. With SQLite's default rollback journal, each write made, synced and deleted a journal file. On the Windows runner, a write waited up to 2 s on that file ("The server was blocked for 2076 ms"), and every answer waited with it.
- **Fix**: the index uses write-ahead logging with `synchronous = NORMAL`. Nothing is lost if a write doesn't survive a crash: the index is rebuilt from files and git. A scan that resolves the same owners writes nothing; a connection reads the owners again once another connection has written (`PRAGMA data_version`), so two app instances never skip a needed write. Moving the index off the event loop (a worker) was not needed, so there is no ADR.
- **Kept**: the server logs any page answer or work scan that takes 1 s or more, and any event-loop block of 0.5 s or more (checked four times a second), to the host's log (`slow-log.ts`). Methods only, never params.
- **Opening (review)**: the index is rebuilt only when it is corrupt (a failed check, SQLITE_CORRUPT or SQLITE_NOTADB) or from another schema version. A file another program holds locked fails the open and nothing is deleted; the next scan tries again. A rebuild deletes the `-wal`, `-shm` and `-journal` files before the main file. Where the file system refuses write-ahead logging (a network share, `\\wsl.localhost`), the index keeps a rollback journal, synced per write, and the host's log says so.

## 2026-12-03 — BUG-55: an e2e app trace without DOM snapshots (developer)

- **Cause**: Playwright gives its DOM-snapshot script only to pages already in the context when tracing starts, and to pages that start after. A Chromium page joins the context only once it has finished starting, after it copied the init scripts. The harness started the app's trace without waiting and the app opened its window meanwhile, so now and then the window's page fell between the two and its trace had no snapshots (CI run 47229406778: the page joined 58 ms after the trace began starting). Evidence and Playwright 1.64.1's code path are on the card.
- **Fix: hold the window, not loosen the test**: an e2e launch sets `FEATRA_E2E_HOLD_WINDOW=1`; main waits on `windowHold` before it opens the window, and the harness opens it with `openHeldWindow` once `traceUntilClosed` has started tracing. The gate is a global in main that either side may set first, so the order of the app's startup and the test's call doesn't matter. Launches that don't ask (a user's, a second instance the tests start) never wait.
- **Rejected**: reloading the window after tracing starts (every e2e launch would start its page twice), and checking for Playwright's snapshot global (an internal name).
- **Test-only**: users never see it, so no CHANGELOG line.

## 2026-12-03 — STORY-88: agents keep a plain-language changelog (developer)

- **The rule is in the built-in prompts**: the Developer preset ends with `DEVELOPER_CHANGELOG_RULE` (a line per change a user would notice under Unreleased in CHANGELOG.md, under Added, Changed, Fixed or Removed, plain words, no card titles, ids or pull request numbers, nothing for shaping, releases or test fixes); the Dev Lead preset ends with `DEV_LEAD_CHANGELOG_RULE` (check that line at review, write release notes from the changelog in the same style). Both are built in `roles.ts` from `changelog.ts`'s file name and group list, so the words can't drift from the check.
- **Edited presets need no migration**: built-in prompts live in code and an edit is an override file in `.featra/roles/` holding only what the user changed. A user whose override has a prompt keeps it, untouched; one who changed only the model or effort gets the new prompt. Nothing is written to a project to deliver the rule, so no ADR.
- **CHANGELOG.md is a setup item**, like the other knowledge files: in `FEATRA_SCAFFOLD` (so Featra init makes it too) and on the setup page as "CHANGELOG.md", ticked by default. Its text is `newChangelog()`, `formatChangelog` of STORY-87's preamble and one empty Unreleased section. An existing CHANGELOG.md, in any format, is kept byte for byte, since every scaffold write is exclusive.
- **Spec-changed tests**: in STORY-2's and STORY-42's tests (unit, component and e2e), the scaffold, setup-item and setup-page lists now include CHANGELOG.md, and three test titles were renamed to say so. The STORY-42 e2e "existing repository" case now writes its own CHANGELOG.md first, so its Kept list includes it, with new assertions that it shows as Kept and is left as it was. No assertion was removed or reordered.

## 2026-12-04 — STORY-88: review fixes (developer)

- **Only a changelog that exists** (the user's call, "Only if it exists"): the Developer adds a line only when the project already has a CHANGELOG.md, in that file's own format, or under Unreleased and Added, Changed, Fixed or Removed when it has none, and never creates the file. The Dev Lead rule matches. ADR 0060 is amended in place, since it hasn't shipped. The AC1 and AC2 wording tests changed with the spec.
- **A story may add no line**: the Dev Lead checks the story's line, or that it adds none because someone using the product won't notice the change. "A user" is now "someone using the product" in both rules.
- **A changelog in any case is the project's**: a scaffold file can be marked `anyCase`; setup then lists its folder and treats `changelog.md` or `Changelog.md` as Kept, never adding a second root file on a case-sensitive disk. Only CHANGELOG.md is marked, so the other files keep their exact-name check. The regression test makes its folder case-sensitive on Windows (`fsutil … setCaseSensitiveInfo`, best effort); Linux always is.
- **The started chat is proved end to end**: `roles.spec.ts` starts a Developer chat and reads the system prompt the stand-in SDK logged: it is the built-in prompt, rule included.
- **Roadmap**: telling users when a built-in preset they've overridden changes.

## 2026-12-05 — FEAT-24: Featra updates itself (shaping, user)

- **Build the updater now, on unsigned installers**: Windows and Linux install updates themselves; macOS only says a new version is out and links to its download until signing lands. Updating by hand from GitHub Releases was the only way before.
- **Download, then ask to restart**: check at startup and every few hours, download in the background, show Restart to update in the title bar; never restart on its own. Help → Check for updates, and an app setting to turn automatic checks off.
- **Same maturity or higher**: an alpha install is offered newer alphas, betas and stable releases; a stable install only stable releases.
- **Agents at work**: Restart to update warns with the count of working agents and offers Restart when they finish.
- **Release order**: v0.2.0-alpha.1 is cut after FEAT-24 merges, so every later version reaches testers on its own.

## 2026-12-05 — STORY-89: updates install themselves on Windows and Linux (developer)

- **rc sits between beta and stable** (the user's call): the maturity order is alpha < beta < rc < stable. A pre-release name Featra doesn't use is never offered; an install with one counts as alpha.
- **The feed is `releases.atom`, the updater electron-updater's generic provider** (approved design, ADR 0061): Featra's own rule picks the release from the public repo's atom feed (no token, no rate limit), then points the updater at that release's download folder. The built-in GitHub provider (6.8.11) does read `releases.atom` and handles alpha and beta, but it treats rc as a custom channel, can't apply "same maturity or higher" across channels, and turns range requests off. (Corrected in review of PR #121.)
- **`autoInstallOnAppQuit` is off**: an update installs only from Restart to update (`quitAndInstall(true, true)`), never when the user quits.
- **Bundled, not a runtime package**: Vite bundles electron-updater into main, like ws and yaml, so `RUNTIME_PACKAGES` and THIRD-PARTY-NOTICES are unchanged.
- **Checks every 4 hours** after the one at startup; one check at a time, and a ready update isn't downloaded again.
- **The SemVer code moved to work-format** (`versions.ts`), so the app and the release tooling share it; `tooling/release/version.ts` re-exports it.
- **Spec-changed tests**: the packaging test's `publish` is now the GitHub publisher instead of null (it names the feed electron-builder writes; `pnpm package` still uploads nothing); the package-CI test expects each upload step to carry the update files too; the release notes-job fixture carries the update files, so its checksums list them. No assertion was removed or reordered.
- **macOS publishes no update files** until signing; STORY-92 gives it a notice instead.
- **The e2e journey fakes only the platform**: a local feed (`FEATRA_UPDATE_FEED`, honoured only with `FEATRA_E2E=1` and a loopback address) and electron-updater's download and install, recorded in `featraTest.updates`.

## 2026-12-05 — STORY-89: review fixes (developer)

- **A failed download clears a ready update**: electron-updater deletes the installer it had when a newer download fails, so the service drops back to no update and tells the window; Restart to update goes away until the next check downloads again. Updater errors are now logged (`Updater error: …`), not swallowed.
- **One range per request**: the generic provider is set with `useMultipleRangeRequest: false`, as GitHub's release storage doesn't serve several ranges in one request.
- **A malformed `%` escape in a feed link skips that entry**; the rest of the feed still counts.
- **Quitting stops the checks** (`will-quit`), and **electron-updater is loaded with `import()`** only when Featra really checks. Vite keeps it in main.cjs (`inlineDynamicImports`), so the bundle is still one file; its code runs only on that path.
- **Restart without installing**: the startup check finds the installer electron-updater cached, matches its sha512 and reuses it; it isn't downloaded again. (The first report said it was; that was wrong.)
- **`releases.atom` lists only about the 10 newest releases**: recorded in ADR 0061's consequences, with paging as a ROADMAP.md item.
- **AC5's real install and reopen is checked by hand** once a release is out: install v0.2.0-alpha.1, then update to the next release. The tests fake the download and install.

## 2026-12-06 — STORY-90: check for updates (developer)

- **Help > Check for Updates** sits after Troubleshooting and before About Featra, in Title Case like the rest of the menu, in every desktop window (not a plain browser tab). It checks now, whatever the setting, and opens a dialog that follows the check: checking, up to date, the download's progress in whole percents (electron-updater's `download-progress`), ready with Restart to update, or a plain-words failure that names the step (reading the releases, or the download). The error itself stays in the main log. Closing the dialog leaves the check running.
- **A separate check stream** (`UpdateCheck`, `updates:check` / `updates:check-changed`) beside STORY-89's update state, so the title bar's state keeps its meaning and its tests; a malformed check from main reads as a failed check, never as up to date.
- **One check at a time**: a check asked for while one runs joins it and answers with where it stands.
- **Where Featra doesn't update itself** (a build from source, and macOS until STORY-92) the dialog says so; STORY-92 replaces that on macOS with its notice.
- **"Check for updates automatically"** (Settings > General, on by default) gates the startup and 4-hourly checks; the schedule keeps running and reads the setting at each tick, so turning it back on takes effect at the next tick without a restart or an immediate check.
- **ADR 0061 amended** with these rules.
- **Spec-changed tests**: the menu test's Help list now includes Check for Updates; the updater test's fake electron-updater tells `error` listeners from `download-progress` ones (its error-listener count still expects 1); the update service test's helper takes the setting and the check listener; the e2e feed helpers moved to `apps/desktop/e2e/update-feed.ts` to be shared. No assertion was removed or reordered.

## 2026-12-06 — STORY-90: review fixes (developer)

- **Only the sentence is a live region**: in the Check for Updates dialog `role="status"` is on the result's sentence, not around the progress bar, so a screen reader doesn't read out every percent; the bar carries its value (`aria-valuenow`). Spec-changed test: `update-check.test.tsx` now finds the bar and the percent in the dialog rather than in the status, and asserts the status is the sentence alone (stricter than before).
- **The setting is off where Featra doesn't update itself**: the settings snapshot carries `updatesItself`, which main takes from the same update source that makes a check answer "unavailable" (update-host.ts), so STORY-92 turns both on for macOS together. There the switch is disabled and says "This copy of Featra doesn't update itself.", like the Close button row without a tray.
- **An updater that didn't start is a failed check**: with an update source but no running service (electron-updater didn't load, logged), a check answers "checkFailed"; "unavailable" is only for no source. `startUpdateHost` now takes `env` and `platform` from main, so its handler is unit-tested with real code.
- **One percent clamp and one set of check constants** (`wholePercent`, `CHECKING`, `UNAVAILABLE`) in the client's `updates.ts`, used by main too.
- The setting's help now reads "When off, Featra checks only when you choose Help > Check for Updates."

## 2026-12-06 — STORY-91: updating with agents at work (developer)

- **What counts as a working agent is the chat list's rule**, now named in work-format (`isWorking`: the chat's turn is running) and used by both the chat list and the count. A chat waiting on an approval or a question mid-turn counts; one waiting on your reply doesn't; a Queued story session counts (changed in review, below); a running subagent row does.
- **The server counts across every open project** and pushes the count as it changes (`chat.working`, a watch like `chat.list`), since the window watches only the project in front.
- **The restart lives in the window** (`useRestartToUpdate`), shared by the title bar's button and Check for Updates' button, which now opens the prompt in its place. Main's install is unchanged.
- **The prompt**: "Restart to update", "N agents are working. Restart anyway?", with Cancel (the dismiss, focused first; Escape cancels), Restart anyway (danger) and Restart when they finish (primary). For one agent it reads "1 agent is working." and the button "Restart when it finishes", the singular of the AC's wording.
- **The wait** shows "Restarting when agents finish" in the title bar with a Cancel (labelled "Cancel restart") in place of the button, and installs once the server counts none working. It is dropped when the update stops being ready, so it never installs later unasked. If the agents finished while the prompt was open, Restart when they finish restarts at once.
- **A count the server can't give** (unreachable) asks nothing: the restart installs as before, never stuck behind it.
- **ADR 0061 amended** with these rules.
- **Spec-changed tests**: `update-button.test.tsx`'s host-less case renders the button through `useRestartToUpdate` with no updates bridge and no server, since the button now takes the shared restart; its assertion is unchanged. The client's fake chat server answers `working` with work-format's real `workingAgents`. No assertion was removed or reordered.
- **No known gap left** after review: the count no longer drops to 0 between a story turn ending and the session queued behind it starting, or before a Dev Lead is sent the notices it holds (below).

### Review fixes (PR #124)

- **Work Featra is about to start counts.** `isWorking` is now a running turn or a Queued story session. The server also counts a Dev Lead holding story notices it will be sent once its turn is free (`StoryNotices.pending`, which tells the count as it changes); not while those wait for the user after the user stopped its turn, so a waiting restart is never stuck on the user. The server pushes the count a microtask after a change, so a step taken in passing (a story turn ends, then the queued session's `begin` sets it running) never shows 0. Regression tests in `packages/server/test/chat-working-stories.test.ts` failed on the old code (`expected [ +0, 1 ] to not include +0`).
- **The chat list marks every working row that isn't Queued "Working"** (a quiet `.meta`, like Queued and Ended), keeping the dot beside it when the row waits on you mid-turn; a Queued row says Queued. A running row never waits on a reply, so the Working and Queued rows add up to the count. Story agents in the work list use `isWorking` too: `StoryAgents.running` is renamed `working`.
- **Notices held for a Dev Lead the user stopped** don't count, but live only in memory, so a restart drops them. Said in ADR 0061; persisting them is a ROADMAP.md item.
- **The restart hook** ends the wait during render once the count is 0 (lint forbids setState in an effect) and bumps a counter; an effect on that counter alone installs, reading the bridge through a ref, so a new bridge never installs twice.
- **Focus and the live region**: focus moves to Cancel restart as the wait starts. When the wait ends (cancelled, or by itself), focus goes back to Restart to update only if it fell to the page with the Cancel that went; focus elsewhere stays put. The wait's words sit in an `aria-live` region mounted empty with the button, taking `role="status"` while it waits, so they are announced and the existing "no status after cancel" assertions hold.
- **Agents finishing while the prompt is open** turn it into "No agents are working now. Restart now?" (neutral, right for one agent or several) with Cancel and Restart now (installs at once), not a sentence still saying an agent works.
- **The row markers sit beside the row's button, not in it** (CI fix): with "Working" inside it, a row was named "Shaping Working", which a `{ name: "Work" }` lookup also matched, and a subagent row read "Review the diffWorking". Queued, Working and Ended now render as one marker after the button in the row's `li` (`.chat-item`, laid out as `.chat-children li` already was), so the button's name and text stay the chat's title; the button is described by the marker (`aria-describedby`), or by the question while its answer card is open. Queued and Ended had the same flaw and moved with it. The e2e shot of a working row is now taken while the journey's chat waits on its approval (the row shows Working and the dot), in place of a second chat after the install.
- **Spec-changed test (re-review)**: the chat-list test in `restart-with-agents.test.tsx` now counts only what the user sees, the rows showing "Working" and "Queued", against the prompt's number, in place of the Working rows plus rows selected by `[data-waiting='approval']`; a row asking you now shows Working as well as its dot.
- **Spec-changed test**: `restart-with-agents.test.tsx`'s "restarts at once when the agent finished while the prompt was open" is now "says the agents have finished when they did while the prompt was open, and restarts at once": it expects the new sentence (now "No agents are working now. Restart now?") and buttons and clicks Restart now, as the spec changed. Its install assertions are unchanged.
- **The second chat's e2e step failed on a test race, not the product** (CI run 47690231158, Ubuntu only; macOS and Windows passed): `.chat-row [data-working]` expected 1, got 0. The trace shows the message "take it slow" was never sent, so no turn ran: the fill ran while the New chat dialog still said "Starting…", with the page behind it inert and the composer on the page still the first chat's ("use a tool"), and Enter then landed in the new chat's empty composer. The first chat's fill never raced because no composer existed until its chat opened. A user can't type there (inert), so nothing is lost for them. Ruled out: the slow turn ending early (the fake agent's slow turn waits for an interrupt and never started), and the new chat not starting after the install was asked for (it opened). The step is back, sound: `newDeveloperChat` waits for the dialog to close before typing, for both chats, and the step checks the slow chat's own row says Working with no dot, and that it is the only Working row (the first chat's turn is over).
- **STORY-90's update-check e2e failed once on Windows (CI run 47694035452), not from STORY-91's changes**: Help > Check for Updates stayed "Checking for updates…" for the 5 s. STORY-91 changed nothing on the check's path: `useUpdateCheck`/`useFed`, the preload bridge, `update-host.ts` and `updates.ts` are untouched, `bridge.updates` is still the one stable object, and `UpdateCheckDialog` only routes its Restart to update through the shared restart. The trace shows the dialog asked and rendered the check's first state, then got no further push; main logged neither a failed check (it logs failures) nor a download (an up-to-date check logs nothing), so main's feed read through `net.fetch` was still pending. The same test takes 2.8 s on Windows in runs 47680972078, 47687192564 and 47690231158 and passed on Ubuntu and macOS here. Treated as a stalled loopback fetch on the runner and watched on the next run, not changed.

## 2026-12-06 — BUG-57: a check that doesn't hear back fails (developer)

- **Cause, from the logs**: in CI runs 47694035452 and 47695914960 (Windows), main.log shows the check began and nothing after it, and STORY-89's journey never logged "downloading", so both stalled on the releases feed read; why the loopback read stalled is not known. A finished up-to-date check logged nothing, so the log couldn't tell a finished check from a stuck one. The 60 s `AbortSignal.timeout` on the feed read bounded only that read, in update-host.ts, and the download had no bound at all: electron-updater's own 60 s idle limit is a Node socket timeout, which its requests over Electron's network stack don't get. electron-updater also joins its own running `checkForUpdates` and `downloadUpdate`, so a later check would have joined a stuck one.
- **The update service bounds both waits**, in one place (`apps/desktop/src/update-deadline.ts`, `UPDATE_TIMEOUTS`): the feed read gets **30 s** from the request to the last byte (releases.atom is about 20 KB and GitHub answers it in well under a second, so 30 s is far past any healthy answer and still short for someone watching the dialog); the download gets **60 s without progress**, counted from its start (which covers electron-updater's read of `latest.yml`) and from each progress event, not a cap on its length, as the installer is about 125 MB and takes minutes on a slow link. 60 s matches electron-updater's own idle limit for its Node requests.
- **Giving up drops the request**: the service aborts the request's `AbortSignal`; the feed read passes it to `net.fetch`, and the download cancels electron-updater's `CancellationToken` and uses a new electron-updater updater for the next download, so nothing joins the stuck one. The check ends as a failed check, with the dialog's existing plain words ("Couldn't check for updates…" or "Couldn't download Featra X…"); the log names the wait ("…releases.atom didn't answer in 30 s", "the download of Featra X stopped for 60 s").
- **Every check's outcome is logged**: "Update: Featra is up to date" and "Update: Featra X is ready" (a ready update found again too) join the existing download and failure lines.
- **Injectable**: `startUpdates` takes `timeouts` and `after` (the clock); unit tests use a fake clock and a local feed that holds its request unanswered. `libraryUpdater` now takes electron-updater's parts (`library`, `cancellation`) instead of one updater; the updater test's call sites wrap their fake in `only(lib)`. No assertion was removed or reordered.
- **Found on the way, not changed**: `net.fetch` uses the default session, which BUG-40 set to connect directly, so the feed read ignores the system's proxy settings. Reported to the dev lead.
- **ADR 0061 amended** with these rules.

### Review fixes (PR #125)

- **A dropped download's late progress is ignored**, in the updater (only the current electron-updater updater's `download-progress` reaches Featra) and in the service (a download whose signal aborted reports nothing). Tests for both, each shown to fail with its check removed (`expected [ 90, 30 ] to deeply equal [ 30 ]`; the next download's percent moved from 0).
- **A download asked for with a signal that already aborted** rejects before asking electron-updater anything (`throwIfAborted` first); `addEventListener("abort")` alone would have missed it. Tested.
- **The swap is logged**: "Update: dropped a stalled download".
- **A ready update found again logs "Update: Featra X is still ready"**, apart from "is ready" when its download finishes. Spec-changed test: `update-timeouts.test.ts`'s outcome-logging test now expects the "still ready" line for the second check.
- **The changelog and the card say what was unbounded**: in production the feed read already had a 60 s limit; the download had none, and electron-updater joined its own running request. The feed's limit is now 30 s, in the same place as the download's.

## 2026-12-06 — STORY-92: update notice on macOS (developer)

- **macOS checks like the others and says a release is out**: an installed Mac app now has the same update source (the public repo's `releases.atom`), the same maturity rule, 30 s feed limit, 4-hourly schedule, "Check for updates automatically" setting and logging. Where Windows and Linux download, the service in "notify" mode sets the update state to `available` with the version and the release's page, logs "Update: Featra X is out", and reports the same to Help > Check for Updates. It never calls the updater, and electron-updater isn't loaded. The window hears a state change only when the release changes; a release the feed stops offering clears the notice.
- **The platform rule is one decision**: `updateMode` in `apps/desktop/src/updater.ts` (darwin: "notify"; otherwise "install"), passed to the service as its `mode`. The window has no platform rule: the title bar shows the notice for an `available` state, and Restart to update for a `ready` one. Signing macOS later is that rule returning "install" (plus Mac update files and electron-updater's Mac updater); no new UI.
- **The words**: "Featra 0.2.1 is out" with a link reading "Download", named "Download Featra 0.2.1"; the dialog says the same sentence (its live region stays the sentence alone) with the same link under it. The link is the release's tag page, not a direct installer download, so the user picks the right file and sees the notes.
- **The link opens only the repo's own release pages**: main builds it from `RELEASES_SITE` (now in `@featra/work-format/updates`, shared with the window; `updater.ts` re-exports it and a test ties it to `UPDATE_REPO`). The preload's normalizers take an `available` state or check only when `isReleasePage` accepts the page (exactly `releasePage(tag)` for a tag the feed would read as a release, `v` and a version, so no query, fragment, `..` or escaped slash); anything else reads as no update or a failed check. It opens through `ExternalLinkContext` → `app.openExternal` → main's `httpsLink` → the OS browser, the existing path.
- **The page is the real repo's in e2e too**: the local feed stands in for `releases.atom` only; the page link is always GitHub's, and the e2e run records it (`openedExternal`) instead of opening it.
- **`ExternalLink` moved** from `work/ReviewItem.tsx` to `components/ExternalLink.tsx`, to be shared by the review screen and the notice.
- **E2E runs each journey on every OS**: `FEATRA_UPDATE_MODE` (honoured only with `FEATRA_E2E=1`) sets the mode. The install journeys (STORY-89, STORY-90, STORY-91) now set "install", since macOS would otherwise only announce; the notice journey leaves the platform's rule on macOS and sets "notify" elsewhere. The feed env and Help > Check for Updates helpers moved into `e2e/update-feed.ts`.
- **Spec-changed tests**: `updater.test.ts`'s "never … or macOS (it waits for signing)" no longer lists the packaged Mac app, which now checks (a new test says so), and checks an unpackaged Mac build instead; `update-host.test.ts`'s no-source case uses an unpacked Linux build in place of macOS, with its assertions unchanged, and its fake `app.on` now records `will-quit` so a started service is stopped; the service tests' helpers pass `mode: "install"`, and their `atom()` feed builder moved to `test/release-feed.ts`. No assertion was weakened, removed or reordered.
- **ADR 0061 amended** with these rules.
- **Review fixes**: the settings snapshot's `updatesItself` is now `checksForUpdates` (same value, from the same update source), since macOS checks without updating itself. A notice that changes when only the release's page changes is not needed: the page is derived from the version. A failed check after a release is out leaves the notice up. `isReleasePage` now accepts only a release tag (`tagVersion`, the feed's rule) whose page `releasePage` writes exactly as given; it had accepted `%2F`, `v0.2.1%2F..%2F` and `latest`, and is tested against those and a raw newline, a backslash and `%2e%2e`. ADR 0061 says unpacked builds on any OS don't check.

## 2026-12-07 — BUG-58: update checks keep the system's proxy settings (developer)

- **Cause**: `update-host.ts` read `releases.atom` with `net.fetch`, which goes through Electron's default session, and BUG-40 set that session to connect directly (ADR 0046). Behind a proxy that blocks direct connections, every check failed.
- **The download already keeps them**: electron-updater 6.8.11 sends all its requests (`latest.yml`, block maps, the installer) with `net.request` on its own session, `session.fromPartition("electron-updater", { cache: false })` (`electronHttpExecutor.ts`), and Featra never sets that session's proxy. Its public `netSession` getter returns the same session. It has no option to take another one.
- **The fix**: the feed is read through its own session, partition `featra-updates` (`UPDATES_PARTITION`), in memory and uncached, with `session.fetch`. No `setProxy` is called on it, so it keeps what Chromium gives a session nothing has set: the command line's proxy switches if any, else the system's settings. `mode: "system"` was not used: it drops the command-line switches, so `--proxy-server` (an administrator's, or the e2e journey's) would no longer reach the check. Sharing electron-updater's session was not used: macOS never loads electron-updater (STORY-92), and its partition name is electron-updater's.
- **The startup check may look the proxy up, in its own context**: the session is made at the first feed read, and with automatic checks on (the default) that read runs as an installed Featra starts, so the first answer from the review ("never at startup") was wrong. What keeps BUG-40 fixed is that the updates session is a network context of its own, while the window's session and the default one stay direct. `update-startup-proxy.spec.ts` launches with a local feed, automatic checks on and `--proxy-pac-url` at a script that never answers: the chat list's first answer comes from the local server while the startup check is the one asking for the script. A run without an update source never makes the session: `startup-proxy.spec.ts` (BUG-40, BUG-48) launches with no `FEATRA_UPDATE_FEED`, so there nothing asks for the script; a unit test says so. The window's session and the default one stay direct, asserted in `update-proxy.test.ts`.
- **Feed limit back to 60 s (review)**: Chromium waits about 30 s on a proxy script that never answers before it connects directly, and BUG-57's 30 s feed limit fired first, so behind such a script every check failed. `UPDATE_TIMEOUTS.feedMs` is 60 s, so the fallback finishes inside it; such a script delays a check by about 30 s. `update-timeouts.test.ts` changes its expected values to 60 s (spec change, not a weakened assertion) and adds a case where the faked feed read answers only after the fake clock passes 30 s: it failed with a 30 s limit (`checkFailed` for `upToDate`) and passes with 60 s.
- **Shared proxy fakes**: `e2e/proxies.ts` holds the stalled proxy script and the forwarding proxy that `startup-proxy.spec.ts`, `update-proxy.spec.ts` and `update-startup-proxy.spec.ts` use; the specs' assertions are unchanged.
- **Tests**: `update-proxy.test.ts` runs main's real `prepareWindowSession` and update host against fake Electron sessions that keep their proxy setting and record each request; before the fix the feed request went through the default session set direct (failed: `session: 'default', proxy: 'direct'`). `update-proxy.spec.ts` launches with `--proxy-server` pointing at a local forwarding proxy and `--proxy-bypass-list=<-loopback>`, so the loopback feed goes through it; Help > Check for Updates says Featra is up to date, the proxy saw exactly the feed request and nothing else for this computer (the window's socket stayed direct). `update-host.test.ts`'s fake Electron now offers `session.fromPartition` in place of `net.fetch`; its assertions are unchanged.
- **ADR 0061 amended** with this rule.
- **CI fix, found on the way (Gate, run 47750927790)**: `field-save-refused.test.tsx`'s Proof case read "http://localhost:5173nope" for "nope". Cause: `AutoSaveText`'s effect that follows the stored value also ran at mount, and React runs a commit's effects in a later task than the commit; an edit made between the two (the test clears the field as soon as it appears) was put back by that late effect, which still saw the text from before the edit. The effect now does nothing until the value given from outside changes. `auto-save-mount.test.tsx` renders the real field and edits it from a sibling's layout effect, which React always runs in the commit before any passive effect, so the edit lands in that gap on every run (the review's request: the first version raced a MutationObserver against React's scheduler); it fails without the fix (`expected 'http://localhost:5173' to be ''`, rerun with the fix taken out and put back), and unmounts in a `finally`. No CHANGELOG line: a person can't type within that gap. Tracked as BUG-60, at Acceptance on this branch and PR.

## 2026-12-07 — BUG-59: the Windows update feed stall, not reproduced after BUG-58 (developer)

- **Soak of the current code (BUG-58 merged, fbc205f)**: run 47779021618, `soak/windows/updates+update-check+update-card+update-with-agents+update-proxy+update-startup-proxy+update-notice/20` on windows-2025, passed 140 of 140 (each of the 7 specs 20 times, no retries; `update-check` took 2.6 s each time). The stall did not happen.
- **Soak of the code that stalled (net.fetch on the default session, 560213b, before BUG-58)**: run 47780344026, `updates`, `update-check`, `update-card`, `update-with-agents` and `update-notice` 50 times each, passed 250 of 250. The stall did not happen there either, so these specs alone don't reproduce it on either path, and no test can be made to fail first. No product change, no CHANGELOG line.
- **What the failures have in common** (runs 47694035452 and 47695914960, attempt 1, both on STORY-91's branch): each was a full-suite run, and `update-check.spec.ts` failed at the same place, test 105 of the suite, right after the tray specs and `update-card.spec.ts`. In the second run `updates.spec.ts` (test 107, in a fresh Playwright worker after the failure) stalled too, 25 s later, while `update-with-agents.spec.ts` between them passed. main.log in both shows "Updates: checking http://127.0.0.1:…" and nothing after it; at that commit an up-to-date check logged nothing, so main.log can't say whether the read left Featra. The test didn't record whether the feed was asked, since `feed.asked` is checked after the status. Across the Windows full-suite runs from STORY-90 to STORY-92 on the old path, these two were the only updater stalls; none in the 5 Windows full runs since BUG-58 or in either soak.
- **Ruled out by the evidence**: the feed server's listen race (`serveFeed` awaits `listen` before it gives out the address, then and now); keep-alive reuse across tests (each test has its own feed server on its own port and its own Electron); load from the specs themselves (390 soak runs without a stall).
- **Removed by BUG-58, with no proof it was the cause**: the read no longer uses the default session. That session was persistent, so the read went through the profile's HTTP disk cache, made on a fresh profile at the first read; `setProxy({ mode: "direct" })` was called on it at startup; and it shares its network context with anything else that uses the default session. The read now uses `featra-updates`, in memory with no cache and nothing set on it.
- **Still unknown**: which layer stalled (cache, proxy resolution, connect, or the answer), and what the full suite before test 105 did to the runner. The new path brings one new wait, the system proxy lookup; the soak shows it doesn't slow the runner's loopback read (2.6 s, as before), and BUG-58's 60 s bound covers a proxy script that never answers.
- **Diagnostic for a repeat**: `e2e/update-feed.ts` now prints each request it gets with its time, in main.log's format, so the CI log shows whether a stalled read reached the feed. No assertion, wait or retry changed. If it happens again, the next step is a full-suite soak with that line and Electron's `--log-net-log`.

## 2026-12-08 — FEAT-11: UAT (shaping, user)

- **Per feature, before main**: with UAT on, a feature's scenarios run once its last story is accepted, before it merges to main. UAT is a per-project setting (`uat` in `.featra/config.yaml`), off by default.
- **Passing is acceptance**: passing every scenario accepts the feature and merges it to main; there's no separate Accept or merge OK.
- **A Tester session writes the scenarios** from the feature's and stories' acceptance criteria, not the code.
- **Its own space**: a UAT view in the sidebar, a full-width run, linked both ways with the feature's card. Results are saved per click, so a run can pause and resume.
- **Any app**: web apps test in the preview with annotations; any other app gets a checklist.
- **Failures go back through the Dev Lead**: it reopens the story a failure belongs to or files a bug. Failures go at the end of the run, or right away when the user chooses to stop there. The next run holds the failed scenarios plus those the Tester marks as affected.
- **Feedback that isn't a failure** goes to the Dev Lead, who decides between a draft card and a roadmap entry; it doesn't hold the feature back.
- **Stories**: STORY-93 Scenarios at green, STORY-94 Run UAT to accept, STORY-95 A failure goes back, STORY-96 Test web apps in the preview.

## 2026-12-08 — STORY-93: Scenarios at green (developer)

- **Where UAT lives (ADR 0062)**: the scenarios are a `## Scenarios` section of the feature's card, and where the feature stands is a `uat` event in its history (`writing` when the Tester starts, `ready` when it saves). Both travel with the card on the feature's branch, so they survive a restart. Rejected: a separate scenarios file (its own ownership and merge rules) and a frontmatter field (the history already says who and when).
- **The Tester starts from state**: the server's UAT service watches each open project and starts a Tester on a feature that waits at UAT (UAT on, in progress, not accepted, every story finished) and has no `uat` event yet. It writes `writing` first, in the card lane, so a restart or a second scan never starts a second one. Rejected: starting it from the Accept click, which misses a story finished another way or a restart in between.
- **Tester is a sixth built-in role**, editable like the others. Tests that pinned the five built-in roles of the registry and Settings > Roles now pin six (spec change); New chat with UAT off still offers five (below). `role-edit-safety.test.ts` used "Tester" as an arbitrary custom role name, which now clashes with the built-in; it uses "Scout", with its assertions unchanged.
- **Only the feature's Tester saves**: `save_scenarios` is refused for any other chat, for a feature not waiting at UAT and for a scenario from another feature's story.
- **The merge to main waits at Approve**: with UAT on, an unaccepted feature's Accept and Approve say "Waiting for UAT." The feature's PR may still open on its own so its CI runs meanwhile. STORY-94's passing run accepts it.
- **The UAT view shows only while the current project has UAT on**, read from the Work list; the Go menu never lists it. The run is a read-only list of the scenarios until STORY-94. The UAT view and Work share one Work list watch per project (`useWorkList`), so turning on UAT opens no second watch.
- **App.tsx is 317 lines** (322 before): the UAT wiring is in `uat-nav.tsx`; what is left in App is the view branch and passing props through.

## 2026-12-08 — STORY-93: review fixes (developer)

- **Spec decision (PM, via the Dev Lead): with UAT off nothing appears.** New chat (`chat.roles`) leaves the Tester out while the project has UAT off, and the Featra MCP lists `save_scenarios` only while it has UAT on (`uat.tools` on the agent socket). Settings > Roles still lists the Tester, so it can be edited before UAT is turned on.
- **`save_scenarios` follows only the MCP's off switch**, like the Dev Lead's summary: it writes the feature's card, no knowledge file, so the read-only knowledge setting doesn't refuse it. The save moved to `agent-uat.ts` (agent-bridge.ts was over 300 lines). With the MCP switched off under a running Tester the tool stays listed, so its call says why it is refused rather than that there is no such tool.
- **A Tester that can't save isn't started**: with the MCP off, or knowledge read-only (which withholds the whole MCP at `attach`), the card says `no-tools` and the UAT view and card say to turn the MCP on. Rejected: starting it anyway, which leaves the feature at `writing` with nothing able to save.
- **A Tester whose start fails leaves the card `failed`**, not `writing`, and the server log says why. Both `no-tools` and `failed` show "Write scenarios again" on the card, the UAT list and the run (`feature.writeScenarios`), which starts the Tester once the cause is fixed and is refused while one is writing. A start that worked but whose first message failed also ends `failed`, so a retry starts a second Tester chat beside the first; the first one never got its prompt.
- **Leaving UAT**: on the UAT view, switching to a project without UAT goes back to Work, since the view isn't in that project's sidebar.
- **Pages share one empty state** (`PageEmpty`, `.page-empty` in page.css) instead of the UAT view borrowing the Inbox's classes.

## 2026-12-08 — STORY-94: Run UAT to accept (developer)

- **Results live on the scenarios (ADR 0063)**: a Pass or Fail is a `Result:` line on its scenario in the card's `## Scenarios` section, with a `Note:` line kept for a Fail (STORY-95's note). It is saved in the card lane on the owner copy, so leaving the run or a restart keeps it, and the run reopens at the first scenario not run. Rejected: a results file (its own ownership) and a history event per click.
- **A click names its scenario by place and title** (`feature.uatResult`): if the Tester rewrote the scenarios meanwhile, the click is refused with "The scenarios changed. Open the run again." rather than saved on the wrong one.
- **The last Pass is the user's Accept**, recorded in the same write as the result (`withFeatureAccepted(card, "user")`). Rejected: the client calling Approve after the last Pass, which splits one decision across two calls and duplicates the all-passed rule.
- **The merge is FEAT-9's**: `feature-refresh` opens the feature's PR (even with `openFeaturePrs` off) and calls the same `merges.merge` once its facts are mergeable. The run reads the merge from the Work list and the card pane from the card's view; the watch decorates both with the same last read (`uatRead`): merging (with what it waits on, or why the last try failed), checks failed (not merged), or merged (with what stays to do). A merged feature leaves the UAT list.
- **Bug found and fixed**: once the list carried a merge state, a Tester's `save_scenarios` was still allowed after the feature was accepted, which could have replaced the scenarios and their results. The save now needs the feature at UAT (`atUat`); regression test in `uat-result.test.ts`.
- **Spec change, locator only**: STORY-93's run test (`uat.test.tsx`) found the scenario as a list item; the run is now a checklist whose current scenario is a region named by its title, so the test finds it that way. Its assertions are unchanged.
- **Colours from the tone map**: a scenario's Pass and Fail marks and the merge note take their colour from tones.css (done, failed), like any status. The run's error line is drawn in the failed colour as an error message, added to tone-colours.test.ts's listed exceptions with that reason.
- **A checked-out feature branch**: the first CI run of the e2e journey kept the feature's branch checked out beside main, as STORY-93's does for its Tester. A checked-out feature branch stays active after the merge (ADR 0002's ownership), so the run kept reading the branch's accepted copy and said it was merging. The journey now leaves the branch unchecked out, as it is once its stories are done, and the results are commits on it.

## 2026-12-08 — STORY-94: review fixes (developer)

- **A checked-out feature said merging for good after it merged (bug)**: its branch stays the card's owner (ADR 0002), so the card stays In Progress and the facts were dropped. The refresh now keeps a note that it merged with the merge's checked-out note; the run and the card say merged and what stays to do. Regression test in `feature-uat-merge.test.ts`, failing before the fix.
- **Results are commits, also in a checked-out branch (ADR 0063)**: an uncommitted Pass or Accept left the checkout dirty, so switching it to main after the merge failed, and the Accept wasn't in the merged commit. `commitFeature` commits the card there, path-limited; a refused commit puts the card back and saves nothing. Rejected: leaving it uncommitted and telling the user to commit, which the merge note can't make right.
- **Bug found: the PR record dirtied the checkout too**: the new checked-out test still found the card modified after the results were committed; the PR's URL was written uncommitted. A UAT-accepted feature's PR record is now committed the same way.
- **A failed merge says why**: the last try's error is kept and shown as the merge's reason while it waits, as Approve shows its error; checks that failed still come first. Test for GitHub refusing the merge.
- **The card pane reads the same merge as the run**: it ignored CI before, so it could say merging while the run said the checks failed. Tests for the failed and merged states on the card.
- **Copy**: a UAT result without the UAT module says "Saving UAT results isn't available here." rather than the scenarios' message; the run's error line clears when the user picks another scenario.

## 2026-12-08 — STORY-95: A failure goes back (developer)

- **Failures go back in one message (ADR 0064)**: a Fail needs a note, and the click that ends the run with any failure, or "Send now and stop" on the Fail form, sends every failure of the run to the feature's Dev Lead chat; the feature's UAT is then `sent` and the run is closed. Send, then record: when no Dev Lead chat takes the message the result is still saved and the run offers "Send to the Dev Lead". Rejected: a message per failure, which interrupts the Dev Lead per click.
- **The Dev Lead routes each failure with `route_failure`**: to a story of the feature, which is reopened (a `reopened` event, the note as a task, back to the first stage with its Accept and checks withdrawn when it was finished), or to `bug` with a title, which files a bug under the feature. The scenario keeps a `Sent to:` line; the run says "Sent to STORY-n" or "Waiting for the Dev Lead". Rejected: Featra picking the story from the scenario's `Story:`, which is where it came from, not necessarily where the cause is.
- **The follow-up run is the Tester's**: `needsTester` now includes a feature whose failures were all routed and which waits at UAT again, which closes this card's note that a story reopened after `ready` got no new Tester for reopens routed from a UAT run only (corrected in review: a story reopened any other way, or a bug filed under the feature outside a run, still gets none). The Tester calls `mark_affected` with the passed scenarios the fixes may change; those and the failed ones get `Run: n` and no result, the rest keep their Pass. The run shows only the current run and says "Run n".
- **Feedback is a `## UAT feedback` section** on the feature's card, numbered, sent to the Dev Lead as it is left, routed with `route_feedback` to a draft card or `roadmap`. Nothing that gates the merge reads it.
- **The MCP sends parsed input, so the parsers are idempotent**: `parseRouteFailure` and `parseRouteFeedback` read their own output as itself (unit test in `uat-back.test.ts`).
- **Spec change, test step only**: STORY-94's "saves a Fail" client test now types a note and clicks the form's Fail, since Fail asks for one first. Its assertions are unchanged. `uat-result.test.ts`'s setup gained the Dev Lead chat the send needs.
- **The e2e journey's agents are scripted, Featra's handling is real**: the fake SDK's Dev Lead routes each failure to the story it came from and feedback to the roadmap; the follow-up Tester marks the first passed scenario affected (`fake-agent-turns.mjs`).
- **Bug found in CI (macOS): UAT read a branch git had moved as it was before.** A watched project's rescan reuses what git said last time until a watcher hears a ref change (ADR 0016). UAT's writes are commits onto a feature branch nobody has checked out, which move only a ref, and macOS reports that late; the Dev Lead's `route_failure`, a moment after the run's end committed `sent`, read the card from before and was refused. `WorkWatches.scan(dir, { git: true })` reads git again, and the UAT service (results, sends, routes, follow-ups, accept) reads through it every time. Regression tests failing before the fix: `work-watch-git.test.ts` and `uat-back-late.test.ts`, with a file watcher that never fires. Rejected: making every action scan read git, which undoes ADR 0016 for the rest of the app.
- **Spec change, locators only**: the e2e journeys found the sidebar's UAT button and the run's Back by a name now also contained in a chat titled by its first message ("UAT feedback on …") and in "Send feedback". `uat-failure.spec.ts` and STORY-94's `uat-run.spec.ts` match those names exactly; their assertions are unchanged. The journey's follow-up run is checked on the run the user left open, which turns into run 2 by itself; opening it again from the UAT view clicked a list the open run hides.
- **Review fixes (ADR 0064 updated)**, each with a regression test failing before the fix:
  - **Bug: a reopened story kept its merged PR**, so the PR poller settled the fixes on the old PR. `reopenedStory` clears `pr` and `branch`; `uat-reopen-pr.test.ts` drives the reopened story through the real spawn, PR opening, Accept and merge, and sees a second PR merged.
  - **Bug: the run took clicks while the follow-up Tester was picking scenarios.** Results are taken only at `ready` (`resultRefusal`), on the server and in the run.
  - **The send's failure is no longer the result's**: `feature.uatResult` answers `{ unsent: why }` with the result saved, and the run shows why beside its Send button. Spec change: `uat-back.test.ts`'s two "the chat refuses" cases now expect that answer instead of a rejection, as the review asked.
  - **Not recorded is surfaced and never sent twice**: the server remembers a send or feedback the card didn't record and records it with the next call; feedback keeps its number. In memory only: a restart sends again.
  - **Unrouted failures can be sent again** once the Dev Lead's chat isn't working on them; refused while it is on a turn or asking. Only those are quoted.
  - **Feedback routes after the merge**: the card is written where the base has it (`uat-feedback-route.ts`), and the run keeps the feedback list once merged.
  - **A retried bug route finds its bug** rather than filing a second; the Fail note is capped on the server; the failures section's label says whether they were sent. Spec change, locator only: the client "offers to send them again" test finds the unsent section by its new label.
  - **Not fixed here, documented**: other plumbing writers onto an unchecked-out branch can leave a reader with stale git; refreshing git after `commitCardOn` touches every such writer, so it is left for its own bug (ADR 0064 Consequences).

## 2026-12-11 — FEAT-12: Knowledge promotion (shaping, user)

- **At hand-in**: a story's or bug's session promotes what it learned before the work goes to acceptance, while it still has the context.
- **What**: domain terms (CONTEXT.md), decisions not yet logged (decisions.md, an ADR for big ones), answered and new open questions, and how-to notes and gotchas in a new NOTES.md at the project root. CLAUDE.md and AGENTS.md are never touched.
- **A final sweep, not a replacement**: agents keep logging as they work; the hand-in adds what's missing and prunes only the story's own entries that turned out unneeded.
- **Corrections**: wrong terms and notes are fixed in place; a wrong decision is superseded by a new entry, and the old one is marked superseded, so its history stays.
- **By setting**: Edit writes onto the story's branch and the Accept view lists the changes without ticks; Propose edits lists them ticked in the Accept view, where the user can untick or reword them; Read only, or a project with acceptance off, sends them to the Inbox, where approving writes them to the branch the work merged into.
- **Bugs too**, the same way.
- **Stories**: STORY-97 Promote facts at hand-in, STORY-98 Review facts when accepting, STORY-99 Review facts in the Inbox.
- **Settles the STORY-47 question**: under Propose edits, logging during the work still goes straight in with Undo; the review comes at hand-in, where the story's own unneeded entries can be pruned.

## 2026-12-11 — STORY-98: Review facts when accepting (developer)

- **Accept writes the kept changes by one commit on the card's branch** (ADR 0067, amended): `<id>: knowledge accepted`, made on the tip the scan read and fast-forwarding a checkout that has the branch, then the accept is recorded. All in the card lane; a change that no longer fits refuses the Accept and names it, writing nothing. Rejected: writing into the worktree uncommitted (the merge takes the branch, so the files would be lost if the session never commits again).
- **The commit moves a story's branch, so Verified is withdrawn by system** and the story stays accepted in Acceptance until its checks pass on the new commit; with GitHub the branch is pushed to its PR, never forced. Rejected: keeping Verified, which would merge a commit no check ran on.
- **A review names every waiting change**, else it is refused as stale, so a later hand-in is never written unseen. An Accept with no review (a Work row, a chat) keeps them all as handed in, as the view lists them ticked.
- **Bugs have Accept, no Send back.** **Spec change**: STORY-23's rule that only a story is accepted is reversed for bugs, as STORY-98 asks; `acceptance.test.ts`'s case that a bug in Acceptance is refused now expects it accepted, and the case for a project with no Acceptance stage is kept on its own. A bug's Accept is still offered only where its feature's branch is checked out (roadmap: Accept a bug from anywhere).
- **The hand-in's session is kept on the card while changes wait** (`knowledge.from`), so entries written at Accept name the session that handed them in, not the user.

## 2026-12-11 — STORY-98: review fixes (developer)

- **Merge waits for Accept while knowledge changes wait** (ADR 0067, amended): the Merge button and auto-merge are refused for an unaccepted story with `pending` changes, so a merge can't strand them.
- **An Accept with no review is refused while changes wait.** **Spec change**: the earlier rule (no review keeps them all) is reversed; `knowledge-review.test.ts`'s "are all the waiting ones, as handed in, with no review" now expects the refusal. Accept on a Work row or in a chat opens the card to review them instead.
- **A bug is accepted from anywhere**: with its feature's branch not checked out, its accepted card and the kept changes are one commit on that branch, from its tip. Rejected: a second commit for the card mark (a crash between them leaves knowledge written and the bug unaccepted). The roadmap entry "Accept a bug from anywhere" is done and removed. The rule for a bug reaching Done (nothing records Verified on a bug) is held for the user's answer.
- **Verified and the push follow the branch, not the call**: Verified is withdrawn when the tip isn't the commit the checks passed on, and the branch is pushed when its tip isn't the PR head, so a retried Accept after a failed card write settles the same way. A check result read for an older head is dropped in the lane. The push runs in the background and the PR poller retries it; Accept no longer waits on the network.
- **Send back after a lost Verified**: an accepted story whose checks then failed can be sent back, clearing the Accept. **Spec change, narrowed**: STORY-23 AC4 (no Send back after Accept) still holds for a story accepted before it was ever Verified; only a story whose Verified was withdrawn after Accept is let through. Rejected: any accepted, unverified story (it would break STORY-23's case of Accept before the checks pass).
- **A term or note reworded to a name its file already has refuses the Accept**, naming the change, instead of being dropped silently as already there.
- **A rewording's problem is shown without "Change 1:"**: the form is for one change. **Spec change**: the client test's expected text drops the prefix.

## 2026-12-11 — STORY-98: re-review fixes (developer)

- **Send back counts only a Verified lost after the latest Accept.** A story verified, then unverified by a push, then accepted while its checks re-run keeps Send back refused (STORY-23 AC4). The knowledge commit's withdrawal is now recorded after the Accept, not before it. Rejected: any withdrawal in the history, which let that story through.
- **A new hand-in on an accepted card withdraws the Accept** (by system), when it leaves changes waiting, so the review and Accept are offered again and the merge gate applies. Rejected: keeping the Accept, which let new changes merge unreviewed.
- **The merge gate applies only when acceptance is required.** With it off, the changes stay pending on the card and don't block merging; STORY-99 turns them into an Inbox item. Rejected: gating anyway, which strands the story since nothing would accept it.
- **Push again only when the branch is ahead of the PR.** When the PR has commits the branch lacks, nothing is pushed and the push doesn't withdraw Verified; the card shows one note, which the PR poller clears once the branch is no longer behind, accepted or not. With checks in CI, a PR read still withdraws Verified while the branch's tip isn't the PR's head, as for any story. Rejected: retrying the push at every poll.
- **An adopted PR's CI verdict is compared with the PR's head** when the branch has no upstream.
- **A second Accept of a bug on its feature's branch is told it is already accepted**, checked before the review.
- **A Verified already behind the branch's tip at Accept is withdrawn before the Accept entry**, so a story accepted while its checks re-run keeps Send back refused, in local-checks mode as in CI. A withdrawal the Accept's own knowledge commit causes still follows the Accept and allows Send back. Known edge: an Accept retried after its card write failed sees its own earlier knowledge commit as already behind.
- The bug Done rule is STORY-100's.

## 2026-12-11 — STORY-99: Review facts in the Inbox (developer)

- **Read only proposes rather than writes** (ADR 0067, amended): under Read only, or Propose edits with acceptance off, a hand-in's changes stay on the card's `pending` marked `inbox: true`. They hold nothing back: no Accept review, no merge gate, no withdrawn Accept. Under Read only the MCP is offered again but lists only `hand_in_knowledge`, and the server refuses every other agent call with "Read only is on" (see the review fixes below).
- **"Finished" is merged into the feature** (amended in review; was: merged or in a done stage). Acceptance alone isn't finished: more hand-ins may follow it. Bugs aren't merged and can't reach Done yet, so a bug's Inbox items arrive with STORY-100; until then its card says how many changes wait.
- **The Inbox item lives on the card, wherever the card is now.** A merged story's card is on the branch it merged into, so the item outlives the story's branch; items are read from each open project's scan, so they survive a restart with no store of their own. Rejected: a separate Inbox store (it would drift from the card and need its own cleanup).
- **Approve writes change by change**, unlike Accept's all or none: a change that no longer fits, or one reworded onto a name the file already has, stays waiting with why, and the rest are written in one commit `<id>: knowledge approved` on the card's branch, from its tip, fast-forwarding a checkout that has it. Dismiss drops them all in a card-only commit `<id>: knowledge dismissed`. A stale review or a rewording the rules refuse is refused whole, as at Accept.
- **The Inbox reuses the Accept view's review** (`useKnowledgeReview`), which now shows a change's problem under it ("Doesn't fit: ...").
- **Spec changes** (the old Read only rule was "no MCP, no hand-in"): `agent-mcp.test.ts` "is offered no tools" is now "is offered the MCP, which is told Read only is on"; `knowledge-hand-in-rule.test.ts` (work-format) expects the hand-in rule, the Dev Lead's bug rule and the story's first-message line under Read only, saying the changes wait in the Inbox, where it expected none; `knowledge-hand-in-rules.test.ts` (server) expects the Read only rule and line to say so instead of null; `knowledge-hand-in-told.test.ts` expects the Dev Lead to be told the bug rule under Read only too, where it expected no hand-in tool in its prompt.
- **The auto-merge journeys' world takes more of the project and environment, and two hooks** (`githubApp(state, { env, files })`, `provenStory(world, page, { featureStarted, storyStarted })`), so the Inbox journey turns Read only on after the Dev Lead has drafted (drafting is off under Read only) and waits for the hand-in before the story's tests are linked.

### Review fixes (PR #139)

- **A story's Inbox item appears only once merged, with its card on the feature's branch.** Accept's marks and the hand-in write the worktree's card uncommitted, so a Done story's branch tip disagreed with the scan: Approve said nothing waited, failed as busy on the dirty checkout, or moved the story's tip after Verified. Now an item exists only when the card's owner isn't a story worktree; Approve checks that the tip's hand-in is the one listed, and refuses a card changed and not committed where its branch is checked out with "...has changes that aren't committed yet", not "busy". A worktree kept after the merge (see the second round below) no longer hides it. Regression test: `knowledge-inbox.test.ts` (server), a real Accept left uncommitted, then a real Merge. Rejected: committing the Done card first, which moves the story's tip after Verified.
- **The server is Read only's gate again** (`readOnlyGate` in `call()`): under Read only only `knowledge.handIn` and `knowledge.readOnly` pass; every other agent call (feature summaries, bug reports, UAT routing and scenarios, session messages, checks, merge requests, actions, browser calls) is refused with "Read only is on". The MCP's own check fails closed. Saving the knowledge setting tells running chats' MCPs their tools changed. Rejected: relying on each tool's own refusal, which most don't have.
- **Approve says when it left the branch ahead of GitHub**, with the same note as Merge, Abandon and settle (`aheadNote`, now shared from `merge-settle.ts`).
- **Copy and access**: "1 change written. 1 didn't fit and is still waiting."; Approve and Dismiss are named with the card; the "Doesn't fit" note is the tick's description; ids include the project, as the all-projects Inbox can list the same card id twice; the last Approve's result stays on the page as a status line once its item goes; Dismiss asks to confirm, in the app's inline confirm. A problem that names no change is the item's error, not every change's. Under Read only the hand-in rules no longer say to move the card (a session can't), and the Dev Lead's no longer says to close the bug.
- **Shared, not copied**: the branch tip read (`knowledge-branch.ts`: `branchTip`, `branchOf`, `tipOf`), the outside-link refusal and the session name of a hand-in that names none (`sessionOf`) serve Accept and the Inbox. The Inbox's protocol entries moved to `protocol-knowledge.ts`; the Inbox view's lists come from `useInboxApp`.
- **Spec changes**: `agent-message.test.ts` and `uat-bridge.test.ts` expect a Read only chat's session message and UAT save to be refused with "Read only is on" (the save itself moved to a Propose edits test); `knowledge-inbox.test.ts` (work-format) `finishedWork` is false for Done-but-unmerged and for a bug; the server `knowledge-inbox.test.ts` no longer expects the story's checkout fast-forwarded (the card is on the feature's branch, which nothing has checked out); the client Inbox tests find Approve and Dismiss by their card-named labels, read the page's status line, and confirm Dismiss; `knowledge-hand-in-rule.test.ts` expects Read only's rules to leave out moving the card and closing the bug.

### Second review round (PR #139)

- **A merged story's knowledge reaches the Inbox though its worktree was kept.** Branch rules never mark a story worktree merged, so a worktree that settle keeps (files of its own not committed, or a locked folder on Windows) went on owning the card and hid its Inbox item for as long as the folder stayed. The Inbox now treats a story worktree's card that has merged as living on the branch its last merge went into (`landedOf`), reads it there, and Approve and Dismiss commit onto that branch and write the kept worktree's copy alike, so the scan agrees. Regression test: server `knowledge-inbox.test.ts`, the story's worktree locked so a real Merge keeps it; the item appears and Approve writes onto the feature's branch. This replaces the first round's "known limit".
- **Dismiss doesn't ask GitHub.** It writes no knowledge, so it no longer runs the ahead note's fetch; Approve's runs after the card lane is released. Regression test: Dismiss leaves the remote-tracking ref it would fetch untouched.
- **The Inbox's "N changes written" line clears at the next Inbox action** (Approve, Dismiss, or answering a request); it stays a polite status. Client test.
- **Accept and the Inbox each keep their own wording** for a hand-in that names no session: "Accepted by the user" at Accept (as STORY-98 had it), "Reviewed by the user" in the Inbox; one function (`sessionOf`) with the act passed in. Moving the string in the first round had changed Accept's to "Reviewed". Tests: `knowledge-accept-bug.test.ts` and `knowledge-inbox.test.ts` (server).
- **The Read only gate test covers every agent call** but those Read only lets through and those that refuse it themselves, derived from `AGENT_METHODS`, so a new call is covered when it is added.
- **A plan that refuses with no reason** gives the item "The knowledge changes couldn't be written. Try again." rather than an empty error.

## 2026-12-12 — STORY-100: Bugs earn their evidence (developer)

Dev Lead-level calls made in the story, recorded here (ADR 0068). STORY-99's "a bug's Inbox items arrive with STORY-100" and STORY-98's "the bug Done rule is STORY-100's" are now done: a done bug is finished, and its waiting changes are an Inbox item.

- **A bug is checked at its own commit**: the newest first-parent commit on its branch that changes more than cards. Commits of cards alone (Featra's records, another bug filed or checked) don't move it, so two bugs on one feature don't re-run each other and a record never withdraws itself. Rejected: the branch tip (each record would withdraw itself), the bug's own files only (a merged story can break the fix without touching it), recognising record commits by message.
- **Its evidence is recorded where its card is**: written in a checkout that has its branch, else one card-only commit `<id>: checks recorded` on the branch tip. Rejected: a side ref or a store outside the card (evidence lives on cards, ADR 0004).
- **Local checks run in a temporary detached checkout** of the own commit, as a feature's do, whether or not the branch is checked out; the user's checkouts are never touched. They run when the bug reaches review and when its branch moves, not at startup; a verdict already recorded for the own commit isn't repeated unless the user asks (Run checks).
- **CI is every check GitHub reports on the own commit** (check runs and commit statuses through `gh api`), all of which must pass, read on the PR interval only while a project has bugs in review and may use CI, and on Run checks and focus. Proven comes from CI's test report for that commit, as for a story, without a run link (a bug has no PR; see the review fixes below, which link the commit's checks). Rejected: the feature PR's rollup (the PR's head is rarely the bug's own commit, and the PR is opened late); required checks only (a bug has no PR base to say which).
- **A Verified for a commit that is no longer the own commit is withdrawn first**, by system, before the checks run again.
- **Done**: Verified and accepted, whichever comes last, as for a story (`settleDone`). Proven is shown and asked for as a gap, not an extra gate, as for a story; the AC's "Proven where it has criteria" is read that way. Under acceptance off, a bug still needs the user's Accept to move to Done on its own, as before.
- **A read-only bug card still offers Run checks** (its checks never write into a checkout) and, where Accept on the branch applies, Accept. A failed check's other next steps are a story's, without Send back, which a bug doesn't have.
- **One command runner is shared** by stories' and bugs' checks (`createWorkChecks`), so at most two commands run at once across both. Stories' and bugs' requests share their queueing (`check-requests.ts`).
- **Spec changes**: `checks.test.ts` (work-format) "applies to stories only" is now "applies to stories and bugs, in review and Acceptance only": it expected `false` for a bug in review. `knowledge-inbox.test.ts` (work-format) `finishedWork` is now true for a Done bug (expected false), still false for one in Acceptance or Cancelled; its "a bug's changes for the Inbox" test now expects the item once the bug is Done, where it expected none ever. `fake-gh.cjs` answers `gh api` for a commit's check runs and statuses, and fails it when signed out, as real `gh` does.

### Review fixes (PR #140)

User decisions: until a PR includes a bug's commit its checks run on this computer, then in CI, and the card says which (A); with acceptance off a Verified bug reaches Done without Accept (B). Dev Lead calls, recorded here.

- **A run's result is never dropped by a request that came in meanwhile.** A request during a run used to make the run stale, throwing its verdict away; the loop then ran again, so a Verified bug's new commit ran twice and two bugs moved together ran twice each. A run's result now stands unless the bug's own commit moved (recording checks that itself). Regression test: server `bug-checks-runs.test.ts` (one run per new commit; once each for two bugs moved together; a story merge runs a Verified bug's checks again).
- **The own commit is found by git, in two bounded queries** (`codeCommitArgs`, a pathspec that leaves out `.featra/cards`, then `newestMergeArgs`), not by walking the branch's whole log in Node, which never ended on a long branch of card commits. An empty commit no longer counts as one, and a branch of card commits alone has none. Regression test: server `bug-own-commit.test.ts`, work-format `bug-commit.test.ts`.
- **CI's test report is read until it is ready** (D): a passing commit is Verified at once and its card says "CI's test report isn't ready yet."; the commit is read again on the interval until its report is read, and the earlier proof stands until then. Regression test: server `bug-checks-ci.test.ts`, the interval fired by the test's timers.
- **A bug's CI proof links to the commit's checks page** (D), `https://github.com/<repo>/commit/<sha>/checks`, labelled "CI checks". Rejected: no link (the story's run link has no PR to come from).
- **Every page of a commit's checks is read**: up to ten pages of 100, and a list shorter than GitHub's `total_count` reads as unread, never as a pass. Regression test: 150 check runs with a failure past the first hundred.
- **Proven doesn't gate a bug's Done** (C): a story's Done doesn't wait for it (`checkTransition`), and a bug's rules match a story's. The card's second criterion is reworded to say so; Proven is still shown and asked for as a gap.
- **`checksApply` is a story's again**, and bugs have `bugChecksApply`: the review capture at a move to Acceptance no longer asks a bug for its screenshots. Regression test: server `card-report-bug.test.ts`.
- **A deleted branch says so**: Run checks on a bug whose branch is gone says "That bug's branch is gone." (not "That story isn't in review here.": its card went with the branch, so it is known by its id), and what its card showed is forgotten. Regression test: `bug-checks-runs.test.ts`.
- **Check checkouts a quit left behind are swept** when their project opens, the bugs' and the features' alike (`createCheckoutSweep`); one this run still uses is kept. Test: server `check-checkout-sweep.test.ts`.
- **A done bug on a checked-out branch** has its evidence and Done written to the card there, not committed, as a story's are; the Inbox then refuses Approve and Dismiss as edited until it is committed. Recorded in ADR 0068 as a known limit rather than committing into the user's checkout.
- **Tidying**: one "Checks couldn't run: " (`CHECKS_FAILED`) for stories, bugs and features; the CI read builds on `blankChecks`; the `CHECK_NOTES` alias is gone; the bug tests share `bug-branch.ts` and `bug-check-command.ts`.
- **Spec changes**: the card's second criterion drops "Proven where it has criteria" as a condition of Done (C). `checks.test.ts` (work-format) has its original "applies to stories only" back, with a new `bugChecksApply` test beside it. `bug-checks-ci.test.ts` now gives the feature an open PR that includes the bug's commit, which CI mode needs before it reads CI (A), and its check command is confirmed for the no-PR case. `acceptance.test.ts` (work-format) gains "moves a Verified bug on its own with acceptance off" (B); the first round's "Under acceptance off, a bug still needs the user's Accept" is reversed. `fake-gh.cjs` pages a commit's checks with `total_count` and answers a commit's pull requests.

### Re-review fixes (PR #140)

Dev Lead rule, recorded in ADR 0068: **whenever CI can't speak for a bug's own commit, its checks run on this computer, and the card says so.** CI is used only when a PR includes the commit _and_ CI has reported on a commit whose code is the same.

- **A commit GitHub doesn't have runs locally.** GitHub answers HTTP 422 ("No commit found for SHA") for an unpushed commit; that read as "CI couldn't be read" and nothing ran. It now counts as not in a PR, so the checks run here and the card says "Checks run on this computer until a PR includes this commit." Regression test: server `bug-checks-ci-local.test.ts`, with `fake-gh.cjs` answering 422 as GitHub does.
- **gh signed out or unreachable runs locally too**, with "Checks run on this computer: CI couldn't be read." Regression test: `bug-checks-ci.test.ts`.
- **CI is read from the nearest commit with the same code.** Once the fix is pushed with a commit of cards on top, CI reports on that head only. The own commit and up to ten later first-parent commits that differ from it in cards alone (`git diff --quiet`, cards left out) are read nearest first; the first CI reported on is used, its test report read and linked. None reported: the checks run locally, "Checks run on this computer: CI hasn't reported on this code." Nothing waits. Regression test: `bug-checks-ci-local.test.ts`.
- **No GitHub remote** in CI mode runs locally with "Checks run on this computer: this project has no GitHub remote." (it was a note that ran nothing).
- **Check checkouts are swept only when clearly abandoned**, so two Featra processes on one repository don't remove each other's: each checkout has a `<folder>.owner` file with its process id; a sweep removes one whose process has ended, or one older than a day (no owner file: age alone). Rejected: a lock file (left behind by a crash, it would keep the checkout for ever). Regression test: `check-checkout-sweep.test.ts`, with real other processes.
- **A settled bug makes no GitHub calls.** A bug whose card records a verdict for its own commit is skipped before any `gh` call on the interval; only a passing CI verdict whose report isn't read yet, or a failing one, is read again. Regression test: `bug-checks-ci-local.test.ts` counts the calls.
- **A card gone from a branch that is still there** says "That bug isn't in review here.", not that the branch is gone: the branch is checked, as the own-commit path did. Regression test: `bug-checks-runs.test.ts`.
- **A test report that can't be read** says "CI's test report couldn't be read." and is read again; one CI has no runs for says "No CI runs for this commit, so there is no test report." and is settled. Regression test: `bug-checks-ci-local.test.ts`.
- **A run whose own commit moved mid-run records nothing**, and the new commit is checked: pinned by a test with a check command held until the commit has moved (`bug-checks-runs.test.ts`).
- **Tidying**: a check run's `Execute` takes `{ stale, asked }`, so the bug check has no unused `stale` parameter; the report re-read test waits for what it means (the read for the new commit, its report pending).
- **Spec changes**: `bug-checks-ci.test.ts` loses "says CI hasn't reported on its own commit yet" (CI that hasn't reported now runs locally; the new case is in `bug-checks-ci-local.test.ts`), starts with CI running on the commit, and its "says when CI can't be read" is now "runs its checks on this computer when CI can't be read, and says why". `check-checkout-sweep.test.ts` leftovers carry an owner file of an ended process or an old date, as a plain new folder is now kept. `BUG_CHECKS_COPY.waiting` and `unread` are gone (`bug-commit.test.ts` no longer asserts `waiting`), replaced by `ciSilent`, `ciUnread`, `noRemote` and `reportUnread`; `BUG_NOTES.noRemote` is gone. `fake-gh.cjs` answers 422 for a commit named in neither `commitPulls` nor `commitChecks`.

### Second re-review fixes (PR #140)

The user's decision A (run locally until a PR includes the commit, then use CI) now holds after a local verdict too. Dev Lead-level calls, conservative option, recorded in ADR 0068.

- **CI replaces a local verdict in CI mode.** A verdict from this computer was settled for good, so CI never spoke for that bug. It is now provisional: the bug stays on the PR interval, and once a PR includes the commit and CI finished on the same code, CI's verdict replaces it; Verified, failed and Proven follow CI. Regression tests: server `bug-checks-ci-replace.test.ts` (a local pass replaced by a CI failure, a local failure by a CI pass).
- **A bug Done on a local pass stays Done when CI fails it** (coordinator's call). Verified is withdrawn and the card shows the gap "Not verified: CI failed after this bug was done."; the bug is read on the interval until CI passes. Nothing moves it out of Done. Regression tests: `bug-checks-ci-replace.test.ts`, work-format `bug-verdict.test.ts`.
- **What waits on CI is read from the card, so a restart reads it.** It was kept in memory only, so after a restart a CI failure or a report not yet read was skipped as settled. Now a local verdict in CI mode, a CI failure, and a CI pass with a linked criterion unproven at the own commit are read again on the interval. Regression test: `bug-checks-ci-replace.test.ts` starts a second services instance on the same repository.
- **A busy ref is retried.** Writing a branch nobody has checked out (`update-ref`) or fast-forwarding one that is checked out now retries briefly (20 tries, 100 ms apart) when git couldn't take the ref's lock; a branch that moved isn't retried. This is the likely cause of the Inbox Dismiss refusal seen once under load in `bug-done.test.ts`. It couldn't be reproduced in about 13 loaded runs. The refusal was most likely "busy": "gone" needs a changed hand-in, and "edited" needs a checkout, which that test doesn't have. Regression test: server `merge-git-lock.test.ts`, with a real held `.lock` file. `bug-done.test.ts`'s Dismiss assertion now prints the refusal it got.
- **CI is read from the nearest commit it finished on**: a commit still running is used only when CI finished on none of the same-code commits.
- **A commit GitHub stops having after the first page of its checks can't be read** (it read as no checks). Regression test: `bug-ci-reporting.test.ts`.
- **A commit with no checks at all no longer reads as running.**
- **A check checkout whose owner file can't be written is removed** with its folder, and the sweep removes an owner file whose checkout is gone. Regression tests: `temp-checkout-owner.test.ts`, `check-checkout-sweep.test.ts`.
- **Left as is**: Run checks after a restart for a bug whose branch is gone says only that it isn't in review. The branch was named by the card, which went with it, so there is no simple last-known branch.
- **Spec changes**:
  - New evidence event `ci:<commit>`: the verdict at `checked:<commit>` is CI's. A later `checked:` resets it.
  - `CheckOutcome.source`.
  - New gap copy `GAP_COPY.ciFailedDone`.
  - `BUG_CHECKS_COPY.local` is now "Checked on this computer until a PR includes this commit. CI's result then replaces it."
  - `doneWaitsOnCi` and `doneButCiFailed` in work-format `bug-verdict.ts`.
  - `planFor` and `waitsOnCi` moved to server `bug-plan.ts`.

### Third re-review fixes (PR #140)

The user answered the open question on a Done bug that CI then fails: "Reopen it". That replaces the coordinator's stay-Done call above. The rest are Dev Lead-level calls, conservative option, recorded in ADR 0068.

- **A Done bug that CI then fails is reopened** (the user's decision). It moves back to Acceptance, Verified and its Accept are withdrawn, and a `reopened` event by system says "CI failed after it was done.". Its failed checks and their next steps show as for any bug in review, and its feature's approval waits on it again. With acceptance on it needs Accept again; with acceptance off a later CI pass takes it back to Done. Regression tests: work-format `bug-verdict.test.ts`, server `bug-checks-ci-replace.test.ts` (the feature's approval held by it again; after a restart it stays in Acceptance).
- **A Done bug is read from CI only while its feature is open.** Once its feature is merged, Done or cancelled, CI isn't read for it and it is never reopened. A project switched from local to CI therefore doesn't start polling its old Done bugs. Which bugs are read now follows where checks run as resolved (config, else GitHub detection), not only the config. Regression test: server `bug-checks-done-settled.test.ts` (no `gh` call for the old Done bug).
- **A Done bug CI won't speak for is settled on the card.** When GitHub doesn't have its commit (HTTP 422), or a PR has it and CI reported on none of its code, the card records `ci-quiet:<commit>` and it isn't polled again, after a restart too. Run checks still reads it. Regression test: `bug-checks-done-settled.test.ts`.
- **Run checks on a Done bug says why nothing ran** where checks run on this computer: "That bug is done, so its checks don't run again." Regression test: `bug-checks-done-settled.test.ts`.
- **The restart re-read is used up only by a read that gave a verdict.** A first read after a restart that can't reach GitHub no longer skips the unread test report. Regression test: server `bug-checks-restart-unread.test.ts`.
- **The commits after a bug's own commit are bounded**: `git rev-list` lists at most the newest 100. Regression test: work-format `bug-commit.test.ts`.
- **A busy ref is run once and retried up to 20 times, 100 ms apart** (21 runs at most). The code already did this; the "20 tries" above was wrong. `merge-git-lock.test.ts` pins the count. It passes before the fix, since only the docs changed.
- **The card CI's verdict writes into a checkout.** A Done bug in a merged feature is never written now. A Done bug in an open feature whose branch is checked out (the main checkout among them) still has its card changed there, uncommitted, as any bug's evidence is. Recorded in ADR 0068.
- **Spec changes**:
  - Dropped: the stay-Done rule, `GAP_COPY.ciFailedDone` and `doneButCiFailed`.
  - New: `reopensBug`, `reopenedBug` and `CI_REOPENED` in work-format `bug-verdict.ts`, applied by `withCheckEvidence`.
  - New evidence event `ci-quiet:<commit>` (`ciQuietEvent`, `ciQuiet`). `doneWaitsOnCi` excludes it; `doneOnLocal` doesn't.
  - New server `bug-open.ts`: `inOpenFeature`, `doneReadFromCi` and `checksPlaces`. `reviewedBugs` takes the resolved mode.
  - `prIncludes` returns `"missing"` for a commit GitHub doesn't have. `Plan.silent`.
  - `recordCiQuiet` in server `check-evidence.ts`.
  - `LATER_LIMIT` and `--max-count` in `laterCommitsArgs`.
  - New note `BUG_NOTES.done`.

### Fourth re-review fixes (PR #140)

The coordinator's call on the open question about the quiet rule: "the quiet rule as built undoes the user's "Reopen it" in the commonest case, a bug done before its fix is pushed. That isn't acceptable". It replaces "A Done bug CI won't speak for is settled on the card" above.

- **A Done bug waits on CI until CI gives a finished verdict on its code.** HTTP 422 (GitHub doesn't have the commit) and "no checks yet" now mean only "not yet". A Done bug in an open feature is read again on the PR interval until CI passes it (settled: the `ci:` event at its own commit, so it isn't read again) or fails it (reopened). Merging or finishing the feature ends it. Regression tests, each failing on the quiet rule: server `bug-checks-ci-replace.test.ts` (done before its push, then pushed and failed by CI: reopened) and `bug-checks-done-settled.test.ts` (done before its push, then passed by CI: settled and read no more; a feature finished while CI never reported: read no more).
- **One bound for cost.** While GitHub doesn't have the commit, each such bug makes one `gh api commits/<sha>/pulls` call an interval and no per-commit checks reads. `bug-checks-done-settled.test.ts` counts the calls.
- **Spec changes**:
  - Dropped: the `ci-quiet:<commit>` evidence event (`ciQuietEvent`, `ciQuiet`), `doneOnLocal`, `recordCiQuiet`, `Plan.silent` and the `asked` parameter of `doneReadFromCi`.
  - `doneWaitsOnCi` is a Done bug with a checked commit and no CI verdict for it.
- **The done-settled tests wait for the reads each interval starts** (Gate failures at 6867a30 and 906b4f6). The tests' clock fired the PR timers, then took the next timer set as the sign that their reads were done. Another poller's timer could be set first, so the calls were counted while the bug's read was still running. It reproduces every time with GitHub answering late (`apiDelayMs: 600` in the fake `gh`, as on a loaded runner). The fix: a PR poller's timer returns its read (`Timers.set` takes `() => unknown`), and the tests' clock waits for that read. The test now runs with a slow GitHub, and it fails on the old poller. The bug-checks tests that moved the interval the same way (`ci-local`, `ci-replace`, `restart-unread`) now share one clock (`test/interval-timers.ts`). `restart-unread` timed out once under local load on the old clock.
- **The tests' clock waits on the bug checks' own read** (Gate failure at 46b2531; reproduced every run on Linux under WSL Ubuntu). The fix above still counted timers: the clock waited until two interval timers were armed. There are three PR pollers (story PRs, feature end, bug checks). The bug checks' poller was still in its card-change read, with no timer set, so the two others met the count. The measured interval then had no bug read: "expected +0 to be 1". The coordinator's call is to stop counting and await the bug poller's own read. So `Timers.set` takes an optional name (`what`), `createPrPoller` names its interval timers, and the bug checks' are named `BUG_CHECKS_READS`. Each `passes()` waits until that timer is set (its read in progress is done), fires only it, and awaits the read. Server `pr-poller.test.ts` is a unit test of that contract, and it fails on the old poller.
- **Two done-settled tests didn't prove anything.** With the clock keyed to the bug poller, "isn't read from CI once its feature is Done" and "isn't read any more once its feature is Done" waited forever. Their sentinel bug had passed its local check and gone Done, so no bug was left in review and the bug poller had stopped. Their passes had only fired other pollers' timers. Now a bug whose check fails (`fails.txt`) stays in review and keeps the interval going, and each test asserts it is still in Acceptance.
- **The fake `gh` writes its state whole** (Gate failure at eaef2e8: story-prs-api `re-reads open PRs on prs.refresh, after the focus settles` timed out). A `gh` call could read the state file while the test was still writing it, so its JSON parse failed. The story's first PR read then failed, and the next one was 2 minutes out on a clock the test never moves. This is BUG-65's race, and `apiDelayMs` (above) added one more read of the file per call. The state is now written to a temp file and renamed into place: `writeAtomic` in `fake-gh.ts`, and in `fake-gh.cjs` a rename tried again while Windows refuses it. Server `fake-gh-state.test.ts` runs real calls while the test rewrites the state; it failed 18 of 30 calls before the fix. This fixes BUG-65. Its card is left to the lead.

### Fifth re-review fixes (PR #140)

The reviewer's round-5 pass on 9ce13ceb raised two medium items; the coordinator's calls are below.

- **CI that ran only on a later commit settles the bug's local verdict** (coordinator's call: "Don't attribute CI on Y to the bug ... the bug is settled. Its local verdict stands, it isn't read again, and the card says so"). A fix X pushed together with a later code commit Y gets CI only on Y. Once a PR includes X, CI finished on a PR head with other code, and CI reported on none of X's same-code commits, the bug is settled: an evidence event `ci-later:<commit>` after its `checked:<commit>`, the card's line "CI ran on a later commit, so this bug's local result stands.", and no more reads. Y's failure never reopens it, since it may be Y's own fault. This matches the user's "Run locally until a PR". Regression test, failing on the old code: server `bug-checks-done-later.test.ts` (X then Y, CI fails only Y: Done, not reopened, settled, the poller's interval stops, and Run checks asks GitHub nothing more).
- **The cost line is corrected.** Until settled, a bug whose commit a PR includes costs 1 + 2×(1+k) calls an interval (k later commits with its code), plus 2 for each PR head with other code; one while no PR includes it. ADR 0068's "Nothing waits on CI that may never come" was wrong for that case and is replaced: the local verdict stands meanwhile, but the bug is read until CI speaks for its code or is known never to.
- **A feature whose PR merged on GitHub isn't open** (coordinator's call: "Treat a feature whose PR has merged on GitHub as not open, for both the reads and the reopen, even before Featra records the merge"). The pulls read gives each PR's head branch and `merged_at`; a merged PR from the feature's branch is remembered for the run, and its Done bugs are neither read nor reopened. Regression test, failing on the old code: the second test in `bug-checks-done-later.test.ts` (CI fails the commit, the PR has merged: not reopened, and nothing but the pulls call asked).
- **A feature's own Accept isn't withdrawn when one of its bugs reopens** (coordinator's call: "That behaviour is fine"). Its merge waits on the bug again. Recorded in ADR 0068.
- **The nearest later commits are the ones looked at.** `laterCommitsArgs` lists every first-parent commit after the own commit, nearest first, and the first ten are looked at; the old `--max-count=100` kept the newest hundred, which cut off the nearest on a long branch. Regression test, failing on the old code: server `bug-own-commit.test.ts` (150 code commits after a card-only one).
- **Smaller fixes**: `writeBugCard` folded into `recordBugEvidence`; the bug checks' PR interval moved to server `bug-polling.ts`, keeping `bug-checks.ts` under 300 lines; a shared restart helper for the restart tests (`test/featra-again.ts`); what Featra found about a project's GitHub is dropped when the project closes (`checksPlaces().forget`); the STORY-100 card's stale "CI won't speak" line fixed; ADR 0068's over-long lines re-wrapped.
- **Spec changes**:
  - New: the `ci-later:<commit>` evidence event (`ciLaterEvent`, `ciLater`, `settledByLaterCi` in work-format `bug-verdict.ts`), `CheckOutcome.source` `"ci-later"`, and `BUG_CHECKS_COPY.ciLater`.
  - `doneWaitsOnCi` is a Done bug with a checked commit that neither CI nor `ci-later:` has settled.
  - Server `prIncludes` is replaced by `prsWith` (each PR's branch, head and merged state); `Plan.later` and `Plan.landed`.
  - Dropped: `LATER_LIMIT`. The work-format `bug-commit.test.ts` test of `laterCommitsArgs` no longer expects it or `--max-count`; it now expects `--reverse` (a spec change, not a weakened assertion: the limit was the bug).
  - The fake `gh`'s pulls answer gives `state`, `merged_at` and `head.sha` (`FakePr.headSha`).

### Sixth re-review fixes (PR #140)

The reviewer's round-6 pass on 80a9df9b raised one medium item and some nits; the coordinator's calls are below.

- **A PR head is compared with the own commit itself** (coordinator's call: "Decide per head with the real check: sameCodeArgs(own, head)"). `planFor` took any PR head outside the ten nearest later commits for other code, so a card-only head further out was settled as `ci-later` and CI's verdict on the bug's own code was ignored, in review too. Each head is now compared with `git diff --quiet` with the cards left out. A head with the same code joins the commits CI is read from, so its verdict counts as the bug's, a failure (and a reopen) included. Only a head whose code differs settles the bug. A head this computer doesn't have, such as a merge GitHub made with Update branch, is taken for other code. Recorded in ADR 0068. Regression test, failing on the old code: server `bug-checks-done-later.test.ts`, "is reopened by CI's failure on a PR head of its code past the nearest commits looked at" (11 card-only commits after the fix, the PR head on the last, CI fails there: reopened, not settled).
- **A merged feature PR isn't remembered** (nit: key it by PR number, or clear it when a PR from the branch is open again). Dropped the in-memory `landed` set, the conservative option. A feature's PR counts as merged while a merged PR from its branch includes the commit and no PR from that branch is open (`PrWith.open`). Each such Done bug costs one `pulls` call an interval until Featra records the merge, and it is never read nor reopened. This replaces "remembered for the run" above. The merged-PR test now also opens a new PR from the branch with the fix in it: CI's failure there reopens the bug.
- **The merged-PR test is self-contained.** It sets its own PRs, rather than mapping test 1's. The reopen test before it now takes its reopened bug out of review (cancelled) once it has made its point. Left in review, that bug's own commit became the next test's fix, the newest code commit on the shared branch, and it read CI for that fix: the hook's full run failed on the merged-PR test's "only the pulls call" assertion.
- **The bug-done Dismiss flake was a vanished temporary checkout** (`bug-done.test.ts` "has its knowledge dropped by Dismiss in the Inbox", failing under parallel load). Captured in a later run, Dismiss answered `ok: false` with "Git isn't installed or isn't on the PATH" at line 111. It wasn't busy, moved, or a stale list. `checkoutOf` (server `git-checkout.ts`, STORY-97) runs `git rev-parse` inside each detached worktree that `git worktree list` gives, to see if it is rebasing the branch. The bug checks' and feature checks' temporary checkouts are detached, and they are removed as their checks end. When one was removed between the list and the `rev-parse`, git couldn't start in the missing folder: spawn ENOENT, which `runGit` reports as Git missing. So Dismiss, Approve or any card commit could fail while a check ended. A folder git can't start in now counts as not rebasing. Regression test, failing on the old code with that exact error: server `merge-git-checkout.test.ts`, a detached worktree deleted from the disk but still listed. This is a product bug outside STORY-100's own code; it is fixed here because the story's tests hit it, and filing its card is left to the lead.
- **The fake `gh`'s state is saved with the fake's own patience** (local regression run, `fake-gh-state.test.ts`: EPERM on the rename). The test side saved through the product's `writeAtomic`, which gives up after 5 tries (about 250 ms). The fake's own writer in `fake-gh.cjs` tries 200 times, 10 ms apart, and calls read the state all the time. `fake-gh.ts` now renames with that same budget (`renameWhileRead`). It is a test-harness fix, and the product's budget is unchanged. It failed once under parallel load and can't be made to fail on demand, so the test that caught it is its regression test.

## 2026-12-14 — BUG-62: Merge button can stay on Merging after the merge on Windows (developer)

- **The slow step isn't proven; the push's housekeeping is a likely contributor.** The trace of run 48958103568 has the worktree, the local branch and the remote branch gone by 400.97 s, 2.5 s after the click, and the merge call still unanswered at 406 s; the server logged nothing slow. Git's receive-pack runs `git maintenance run --auto --detach` after every push, and on Windows, where it can't detach, the push waits for it. Measured with git 2.55 on Windows: with 8,000 loose objects in the remote, the ref was gone in 174 ms and the push exited at 9.5 s. But merge-story's remote is small (under receive.unpackLimit, far fewer loose objects than gc needs), so neither gc nor a repack is due there: an e2e-sized run took 141 ms with housekeeping and 110 ms without, which doesn't explain 5 s. The trace doesn't rule out the other candidates: the wait for the card lane before settling, and the scans (the final scan took 100 to 495 ms locally over eight merges, with no stall seen).
- **Each settle step logs when slow, so a repeat names it.** merge-settle.ts times ending the session, the wait for the card lane, both scans, the card's commit and write, the worktree's removal and the remote branch's deletion with the shared `timed`/`SLOW_MS` (slow-log.ts, BUG-46), and logs any that takes 1 s or more to the host log. The lane wait has no work of its own to wrap, so slow-log.ts gained `logIfSlow`, which `timed` now uses too. The steps read the platform clock at each step, not bound once, so a test can fake it. No ADR: it follows BUG-46's logging.
- **The fake GitHub does no housekeeping.** GitHub never makes a pusher wait for its housekeeping; the tests' bare repository standing in for it did. A shared test helper, `bareRemote` (bare-remote.ts), makes such a remote with `receive.autogc false`, and `fakeGh` sets it on the remote it is given. Every test and e2e spec that made a bare remote by hand uses it now, except `fake-gh-remote.test.ts`, which makes its remote by hand on purpose: it proves that `fakeGh` itself turns the housekeeping off. No timeouts or waits changed. The product's behavior is unchanged apart from the log lines, so there is no CHANGELOG line.
- **Regression tests, failing on the old code:** server `merge-settle-timing.test.ts` (a slow delete-push and a held card lane each log their step; a fast merge logs nothing; the platform clock is faked) and `fake-gh-remote.test.ts` (housekeeping made due and kept in the foreground, as on Windows, then a delete-push; before the fix the push packed the remote's loose objects).
- **Close with a new card (the user's decision).** Nothing proves the Merge button now goes away promptly on Windows, since the slow step isn't known. The user chose to close BUG-62 on what it delivered: AC1 now says the likely contributor is removed and slow settle steps are logged, and it is ticked. The open cause moved to BUG-70, which waits on a main.log "Settling <id>: <step> took N ms" line to name the step. Rejected: keeping BUG-62 open until a repeat.
- **Left as it is:** a merge without GitHub still deletes the branch from every remote (`deleteFromRemotes`), and a user's own bare remote on disk on Windows makes that push wait for its housekeeping. That is the remote's own work, not Featra's.

## 2026-12-14 — BUG-66: A UAT follow-up run can fail to start after a commit made from another worktree (developer)

- **Root cause: the Tester's start was an edit left in someone else's checkout.** CI run 49063831075 (`uat-failure.spec.ts:27`, Windows): the websocket trace shows the work list updating with STORY-2 Done and the follow-up Tester chat starting and ending about 0.5 s after the test's `commitOnBranch`, so the watcher did hear the side worktree's commit (the card's two suspects were cleared: no missed ref, no stalled scan). The scan that saw the fix ran while the test's side worktree still had the feature's branch checked out. `uat-service.ts` recorded `writing` with `writeFeature`, which, where the branch is checked out, only writes the file there (ADR 0002): an uncommitted edit in the side worktree, which the test (as a developer's session would) removed with `--force` straight after. The branch kept `sent`, so the Tester's `mark_affected` was refused (`withFollowUp` needs `writing`), and as the next scans said the same thing as the one that started the Tester (`observe` passes on changes only), nothing started another: no event for the rest of the test. A local regression test showed the edit left in the checkout (`M .featra/cards/FEAT-1-card.md`, branch still `sent`).
- **Every UAT write in `uat-service.ts` is now a commit** (`commitFeature`): the Tester's start (`writing` / `no-tools`), a failed start, and the Tester's saved scenarios, as the run's results, the routing and the feedback already were (ADR 0063, ADR 0064). A commit there runs the checkout's hooks; one that refuses leaves the card as it was. An automatic Tester start now runs the checkout's commit hooks inside the card lane, so a slow pre-commit gate there can hold the project's card actions until it ends.
- **What the UAT service hears of a feature to start includes where its branch is checked out**, so a start that couldn't be committed in a checkout (a hook said no, or the checkout went mid-start) is tried again once that checkout changes. A scan that says nothing new isn't heard, so without it the start waited for an unrelated change. It is not tried again on its own while the feature stays at the checkout and commit that refused: each refused try writes the card there and puts it back, and the scan that sees it would start the next try, without end (found while adding the Inbox item; `uat-stalled.ts` `refusedAt`). A new commit there is tried, as a fixed hook may need no click (re-review of PR #146); with no checkout nothing is held back, as plumbing writes nothing a watch hears.
- **A refused start shows in the Inbox (review of PR #146, the user's call).** When the start's commit, or the "didn't start" commit after `chats.start` throws, is refused (a hook, an `index.lock`, a merge in progress), the UAT service keeps it in memory beside the ready list (`uat-stalled.ts`) and the Inbox lists "The Tester couldn't start on FEAT-1" with git's reason and Try again. Try again is the UAT's `retry`, through `once`.
- **Try again and the scan start a Tester on the same rule (re-review of PR #146).** A feature may start one when it needs a Tester, or when its card says `writing` while no Tester chat is on it for that start (`uat-seen.ts` `startable`), the state a refused "didn't start" commit leaves; "Write scenarios again" also takes a stuck card. A loose "any feature at UAT with the item" let Try again start a second Tester beside one started from New chat. The item goes once a start, a failed start or the Tester's scenarios are committed, the feature leaves those states, or the project closes. It isn't persisted: after a restart the first scan starts the Tester on a card left `writing` with no Tester chat for that start, and brings the item back if git still refuses. Git's reason shows on its own, apart from what it means, as its last six non-blank lines after "…": a hook such as commitlint prints its verdict last. The sentence above it, "Git didn't save it, so the Tester didn't start.", is true of both refusals: a refused "didn't start" leaves the card saying `writing`, so "nothing changed" wasn't.
- **A Tester chat counts for the start its card last recorded, not an earlier run's (second re-review of PR #146).** The chat list keeps a first run's Tester, so in a follow-up whose "didn't start" commit was refused the scan skipped the start and Try again was refused while the item stayed, a button that always failed. A Tester chat now counts when it started at or after the card's latest `writing` entry (`testerSince`), so one started from New chat since still counts. Rejected: remembering the chat UAT started per feature, which a restart forgets. The rule is applied in the card lane, on the card read there, where the Tester starts (`record`), not before it. The UAT service waits for the saved chats (`chats.ready()`) before its first scan of a project: before they load, a Tester on a `writing` card can't be told from none, and a second one would start mid-write.
- No watch design changed, so no ADR: the watcher and ADR 0066's own-commit channel worked as designed here.
- Regression tests, server `uat-back.test.ts`, "BUG-66": "keeps the follow-up's Tester on the branch once that checkout is removed, and the Tester picks the run" failed on the old code (`expected 'sent' to be 'writing'`). "starts the Tester once that checkout is gone, when its start couldn't be committed there" (a `commit-msg` hook refusing the start's commit) guards the new failure mode the commit brings. It passed before the second change too, because the scan right after the removal still listed the gone checkout and so said something new. That timing isn't guaranteed, so the change stays; this test is a guard, not a fail-first regression test. The deterministic one is "starts the Tester once that checkout leaves the branch…": the checkout switches to a detached HEAD, so its folder stays and only the branch's checkout changes, which the work watch hears through the side worktree's HEAD under git's `worktrees` folder. With the checkout left out of what the service hears, it fails (`expected [ {…} ] to have a length of 2 but got 1`). Server `uat-stalled.test.ts` covers the Inbox item; its "doesn't try again on its own…" test fails with the `refusedAt` check taken out (12 refusals, not 1).

## 2026-12-14 — BUG-63: Approve while a feature's checks run again (developer)

- **Root cause**: Run checks on a feature answered before its run marked itself running (the run's first await came
  first), and the merge facts read before it still said the checks passed. The review screen kept offering Approve
  on the last result until the next read; a click then recorded the Accept and the merge failed with "Checks are
  running."
- **A run is running from the request on**, before anything is awaited, so nothing reads the last result as this
  one's. While any run of the feature is under way here, its merge state says the checks are running, whatever the
  facts read before it said. A run that ends drops the facts read before it, so the screen waits ("Checking…") until
  they are read again. Run checks answers once the watchers have heard. Rejected: answering when the run ends (a long
  run would hold the click), and a generation count on every facts read (more code for the same window).
- **A merge refused only because the checks still run records nothing** (the user's call, option B): no Accept on the
  branch and no kept approval, so Approve stays the step and is offered again once they pass. Every other refusal
  still records the Accept, as STORY-70 decided. Running checks are a wait, not a verdict. ADR 0037's Approve
  amendment names the exception.
- **A local run under way turns Approve off in CI mode too.** Run checks only shows for a feature whose checks ran
  here, so this needs a project that switched to CI after a local run; Approve then waits for that run to end.

### Also fixed here: a Run checks behind a run in flight lost its refusal

- **The race**: in `check-requests.ts`, a request for a card's checks that arrived while a run of that card was in
  flight waited behind it and then always answered null, as if its own run ran. Run checks on a Done bug, arriving
  while the read that its evidence commit had started was still going, answered OK instead of "That bug is done…".
  An asked run followed by one nobody asked for lost its refusal the same way, because the later run's answer
  replaced it.
- **Already on main**: `bug-checks-done-later.test.ts:93` failed on main's own CI at 842de4c6 (run 49305034670) and
  on PRs #143, #144 and #145. It passed only by chance, depending on whether the evidence commit's read was still
  running when Run checks came.
- **Fix**: each request hears the run made for it, which is the first to start after it, by its place among the
  card's runs. Regression test: server `check-requests.test.ts`, whose two tests failed on the old code.

### Review fixes (PR #145)

- **A run started by the merge's own read counts as running.** `checksAt` read the verdict before it requested the
  run, so the read that started one said "pending". An Approve right after the tip moved (no "behind") then failed
  with "Checks haven't passed…", which wasn't taken as still checking, and the Accept was recorded. It now reads the
  verdict again after the request.
- **Only the Approve this click kept is dropped.** An earlier Approve, kept because its Accept couldn't be recorded,
  stays when a later one is refused while the checks run: `approving` says whether it added the Approve.
- **Decision B goes by the refusal's kind, not its words.** The merge throws `ChecksStillRunning` when the checks are
  running and, with them passed, nothing else would stop it. So a refusal where something else also stops the merge
  (conflicts, behind) still records the Accept, as every other refusal does.

### BUG-67: Start makes the feature's branch without waiting on its temporary index (2026-12-14)

- **Cause, from the evidence.** Run 49068928689 (E2E Windows, attempt 1), `design-review.spec.ts:61`. The app's websocket frames show `feature.start` sent at 3.09 s and `draft.approve` answered at 3.48 s. That Start got the card lane then is inferred, not observed. No answer to `feature.start` ever came: not by the branch poll's failure at about 7.2 s, and not by the log copy about 9 s after the click. The log has no stall line (500 ms or more blocked), no slow scan and no slow answer. The failure screenshot shows the Start button still busy and no error. So Start was waiting asynchronously for more than 5 s, without blocking, before its branch existed. That makes it a product delay, not a test that looked too early: the spec polls the branch from the click, and a normal Start takes well under that.
- **Where Start's time goes.** Step timings were added for this bug (`Start <id>: <step> took N ms`, logged at `SLOW_MS` or more, and the wait behind other card writes). A Windows soak of 8 Start-heavy specs, 165 tests (runs 49328348218 and 49340175294), passed. Every step logged: making the commit had a median of 252 ms and a maximum of 1,329 ms, and each other step stayed under about 250 ms. No removal of the temporary index took 200 ms or more. The failing run is a rare outlier that the soak didn't reproduce.
- **The fix.** `commitWithCard` (server `card-commit.ts`) removed its temporary index in `finally` with `rm`'s retries (`BUSY_RETRY`, linear backoff, about 21 s at most), before returning the commit. Start only makes the branch (`update-ref`) after that. On Windows a file git has just written can be held, for example by an antivirus scan, and `rm` then retries. That is one of three waits before the branch that can last seconds with no stall and nothing logged (see below). If the hold outlasts the retries, the commit, and Start with it, failed with "nothing was changed". The removal now runs in the background (`removeLater`). The commit returns as soon as `commit-tree` has made it, and a removal that never succeeds is dropped. The leftover file is in the git folder, which git ignores. `cardIndexesRemoved()` settles once pending removals are done; the tests use it.
- **Not proven: three silent waits fit the evidence.** The soak didn't catch the slow run, and the old logs rule out none of these three:
  - The held temporary index, fixed here.
  - The card-lane wait itself. "Got the lane at 3.48 s" is inferred from Approve's answer, not observed. About 15 lane users could hold the lane after Approve released it.
  - Queued scans. `scanDir` (Start's first and last step) waits behind a scan already running, and each scan can take two attempts plus a 50 ms settle. A scan under `SLOW_MS` is not logged, so several of them in a row leave no trace.

  The new step timings cover all three: the lane wait, "reading the cards", "making its commit" (which includes the index removal on the old code) and "creating its branch". A repeat will show which one it was.

- **Tests.** Server `feature-start-held-index.test.ts` fakes only the file system's removal of the one index. "Makes the branch and answers while the index's removal is still held" timed out on the old code. "Is started, not failed, when Windows never lets the index go" failed on the old code with "Couldn't start FEAT-2; nothing was changed. EBUSY". Two more cover the diagnostics, not regressions: "logs how long a Start waited behind other card writes, when that was slow" and "logs a step of a Start that was slow, such as reading the cards behind a queued scan".
- **Fixture fix.** `feature-start-fixture.ts`'s `indexesLeft` looked for `featra-start-*`. The index has been named `featra-card-*` since STORY-12, so the check could never find a leftover. It now looks for `featra-card-*` after `cardIndexesRemoved()`.
- **The e2e spec is unchanged.** Its 5 s poll measures the app doing the work. It also clicks Start before Approve has answered, because git status is clean before Approve's own answer. That is harmless, because Start queues behind Approve in the card lane.
- **Accepted with a new card** (the user's decision). The first criterion, "the cause is found", was reworded to what was delivered: removing the temporary index no longer holds up Start, and the other waits are timed in the log. It is ticked. Naming the wait that made the failing run slow moved to BUG-73, which waits for a slow Start with the new timings in its log. A shared e2e helper for Approve, Start and the branch poll went to the roadmap. The extra commit seen on the feature branch in Windows e2e after #145 is BUG-72.

## 2026-12-14 — BUG-64: the preview sweep leaves another Featra's checkout (developer)

- **Cause**: the Browser pane's sweep (`browser-preview.ts`, STORY-74) removed every `featra-feature-preview-*` worktree in `git worktree list` when a project opened. Two Featra processes on one repository (a dev build and the installed app) share that list, so opening the project in one removed the preview checkout the other was serving. STORY-100 had fixed the same thing for the check checkouts with an owner file and an age limit, but the preview kept its own sweep.
- **The fix**: the preview uses the checks' sweep, `createCheckoutSweep(git, [PREVIEW_PREFIX], log)` in `temp-checkout.ts`, so one rule decides for both: a checkout goes when the process in its `<folder>.owner` file has ended, or when it is older than `ABANDONED_MS` (a day); one this process made and still uses stays. Preview checkouts already had owner files (they are made by `checkoutAt`). The sweep gains `swept(dir)`, which a preview start in that project waits for, as it waited on its own map before. `checkoutsNamed` is no longer exported. Its log line says "temporary checkouts", as it now covers both.
- **Age limit kept at a day for previews** (the user's decision: keep STORY-100's rule for previews too). A preview can stay open longer than that; another running Featra's preview checkout older than a day is then removed at the next open. Recorded in ADR 0068 and ADR 0047.
- **Tests**: `browser-sweep.test.ts` adds a regression test on the real preview services, real git and a real second process: another running Featra's preview checkout and this one's in-use checkout stay, a day-old one goes. It failed on the old code (`existsSync(another)` false). The existing test there made its "left behind" checkout with this process's `checkoutAt`, which the shared rule now counts as in use; it now makes it as a Featra that quit (git alone, owner file naming an ended process). Its assertions are unchanged. The leftover-checkout and other-process helpers moved from `check-checkout-sweep.test.ts` to `test/leftover-checkout.ts`, shared by both.

### Review fixes (PR #143)

- **A checkout is made by its real path.** Git lists a worktree by its real path, and the sweep knows this process's own checkouts by the path `checkoutAt` made them at. Where the temp folder is reached through a link, as macOS's `/var/folders` is through `/private/var`, the two differed, and the sweep took this process's own in-use checkout for one left behind by it (`abandoned`: its owner is this process) and removed it. `checkoutAt` now takes the folder's `realpath` right after `mkdtemp`, so the folder, its owner file and git's listing name it the same way. Checked first: git lists a worktree added through a Windows junction by the junction's target. Regression test, failing on the old code (`existsSync(mine.checkout.folder)` false): the third test in `browser-sweep.test.ts`, with the temp folder reached through a junction (a symlink off Windows), so it doesn't need macOS.

## 2026-12-14 — BUG-71: E2E sidebar locators match a project named with their words (developer)

- **Root cause**: a Playwright role or text name given as a string matches any name that contains it, ignoring case.
  The project switcher sits at the top of the sidebar, named "Switch project: <folder>", and an e2e project folder ends
  in 6 random letters and digits from `mkdtemp`. In CI run 49399080439 the suffix was "lwoRkQ", so "Work" found the
  switcher as well as the view. BUG-54 fixed only Stop.
- **One helper for the sidebar's views** (`apps/desktop/e2e/nav.ts`): `openView(page, "Work")` and
  `viewButton(page, title)` find the view by its whole name: its title alone or followed by its count ("Inbox , 2
  waiting"), with the count's word from the client's copy. `switcher(page)` finds the project switcher. Rejected:
  `exact: true`, which breaks once Inbox or UAT shows a count.
- **Page-wide short names are exact**: Menu, Send, Back and Create on the whole page take `exact: true`. Each is a
  Button whose accessible name is that word, so exact finds the same button. Locators scoped to a dialog, form, log or
  region can't reach the switcher and stay as they were; a `toHaveCount(0)` with a loose name stays loose, since that
  is the stricter check.
- **The scan covers any name** (`tooling/test/e2e-locators.test.ts`): a button or text locator on `page`, the sidebar
  or a `nav`/`sidebar` variable, with a literal name a switcher could hold, fails unless exact. "Could hold" means
  part of a label the switcher can show for an e2e temp folder, ignoring case: "Switch project: ", a prefix the e2e
  files give `tmpdir()` directly or through a helper such as `tempFolder(prefix)`, up to 6 random letters and digits,
  then nothing or what other projects need. The switcher's words come from the client's copy, so it doesn't depend on
  a lucky name or drift from the product. It failed before the fix with 74 sites.
- **No CHANGELOG line**: only tests changed; users see nothing different.
- **CI fix (run 49417031032)**: with a count, Chromium names the Inbox "Inbox , 1 waiting": the count's screen-reader
  text is a block of its own, so a space comes before the comma. The helper's first pattern wanted "Inbox, " and timed
  out in `knowledge-inbox` and `uat-scenarios`. `e2e-nav.test.ts` has that name as a case; the old pattern fails it.
- **Whole name (review)**: the fix for that, the title as a whole word at the start, still matched a chat named "Work
  on the login". The name is now pinned whole: `^Title(?: ?, N waiting)?$`. The test has such chats as cases; they
  failed on the whole-word pattern.
- **Tooltip in the name (re-review)**: tooltip.css shows a control's `data-tip` as ::after content on hover and
  keyboard focus, and Playwright counts that content in the name, so a hovered Settings is "Settings Ctrl+,". The
  pattern allows any shortcut tooltip after the title and count, built from the app's shortcut table and `buttonTip`.
  `buttonTip` moved from `Button.tsx` to `controls.ts`, which has no React, so the e2e helper can import it; Button
  re-exports it. Rejected: leaving hovered views unmatched, which would fail a locator used right after a hover.

## 2026-12-15 — BUG-75: Merge waits for git's housekeeping on Windows (developer)

- **Cause: the git the user waits on started git's housekeeping, which Windows runs in the foreground.** GIT_TRACE
  (git 2.55) shows `git fetch`, `git commit` and `git merge --ff-only` each starting `git maintenance run --auto
  --quiet --detach` once they end; a push doesn't, on the pushing side. Windows can't detach it, so the command waits:
  with gc due, a merge's `fetchTip` took 843 ms against about 170 ms, and the repository's loose objects were gone when
  it returned. In a real repository a gc can take far longer. Found while looking into BUG-70; it runs before the
  card is written, so it doesn't explain BUG-62's trace, which stalled after the branches were gone.
- **Featra turns it off for its own runs of those commands, in `moveRefs`.** Every git the server runs that moves a
  branch, a worktree or a fetched ref goes through `moveRefs` (ADR 0066), and `own-commits-sites.test.ts` fails a new
  site that doesn't, so that is the one place: `git-housekeeping.ts` puts `-c maintenance.auto=false -c gc.auto=0`
  before fetch, pull, commit, merge, rebase, cherry-pick and am (after any `-C <dir>`). Other git is left as it is.
  `maintenance.auto` is git 2.29 and later; older git ran `git gc --auto` itself, which `gc.auto=0` turns off; a git
  that doesn't know a key ignores it, so this is safe on every version (merging needs 2.38, ADR 0034, but commits and
  feature start don't). `-c` reaches the command's hooks too, so a hook's own git skips the housekeeping as well.
- **The user's own git still does the housekeeping.** Featra never changes the repository's config. Rejected: setting
  `maintenance.auto` or `gc.autoDetach` in the user's repository, which would change their own git, and turning off
  every move's housekeeping by adding the flags to every git, which changes argv for commands that never start it.
- **Regression test:** server `git-housekeeping.test.ts`, real git with git's own trace (GIT_TRACE to a file), so it
  doesn't depend on gc being due or on time. Before the fix it failed with `git maintenance run --auto --quiet
  --detach` started by `fetchTip`, by a commit and by a fast-forward through `moveRefs`, and with the flags missing
  from the argv.
- **CHANGELOG:** Fixed, on Windows a merge or another action that commits could wait for git's own clean-up.
- **CI keeps every e2e launch's log, passing tests' too (BUG-70, BUG-73).** A slow step's `took N ms` line was only
  seen when a test failed: a launch's profile is deleted when its test ends, and Playwright's
  `preserveOutput: "failures-only"` drops the copy evidence.ts makes. When `FEATRA_E2E_LOG_DIR` names a folder,
  evidence.ts now copies each launch's `logs/` to `<folder>/<test's output folder name>/electron-<n>-logs/` as well
  (`kept-logs.ts`; the output folder's name is unique per test and retry). Each CI e2e job sets it to
  `${{ runner.temp }}/e2e-logs` and uploads that as `e2e-<os>-logs`, `if: always()`, for 3 days. Rejected: keeping
  passing tests' whole output (`preserveOutput: "always"`), which would also keep every trace and screenshot, and a
  ci.yml-only copy of the temp profiles while tests run, which races their deletion. `e2e-harness.test.ts` checks the
  folders and each job's step; the job check failed before the ci.yml change.
- **BUG-76 filed:** run 49591548528 of this PR failed `card-evidence.spec.ts:172` on Windows with Work showing "Set up
  project" for a set-up project. It's outside this change (the setup status runs no git that moves refs) and is not
  fixed here.

## 2026-12-15 — BUG-72 and BUG-73: the stray commit in Windows e2e, and slow Start (developer)

- **BUG-72 cause: the commits were the app's own, made where the journeys didn't wait for them.** There were two, one per failing spec.
  - `knowledge-inbox.spec.ts:83`, run 49380854298. The extra commit is merge-settle's `STORY-1: merged into feature/2-shaping` (`cardMessage`), committed after GitHub merged the story's PR. The spec read the branch's tip as soon as the row said "Merged". That word comes from GitHub's PR state (the row's PR chip), which shows before the settle commit lands. The test trace and the app's websocket frames put "Merged" at 6,773 ms, the tip read about 30 ms later, and the worktree removal (the settle's last step) at 7,684 ms. A passing Windows run (49452042319) shows the same commit in its UX shot ("2 commits GitHub doesn't have yet"). So the app is correct and the test raced it.
  - `uat-preview.spec.ts:120`, run 49385336145 (`uat-failure.spec.ts` shares the step). `leadFeature` commits the feature card through a side worktree. FEAT-2 is finished when the app opens, and `openFeaturePrs` is on by default, so feature-refresh opens its PR through the fake gh and records it on the branch (`FEAT-2: PR opened`, an `update-ref`). The side worktree's `git commit` failed with "cannot lock ref 'HEAD': is at 37168187 but expected f4bf73b3": the branch moved under it. This one is inferred from the code and the timing; the run kept no git dump. Had the commit won instead, it would have written the stale card without `pr:`, undoing the app's record.
  - Why these showed up after #145 is not proven. #145 changed when Approve reads checks, not these commits.
- **BUG-72 fix: the journeys wait for the app's commit, and read the card from the branch.** `e2e/branch-cards.ts` holds the two predicates, apart from Playwright so unit tests run them on real git and real card code: `settledTip` (the branch's tip once the story's card there `isMerged`) and `leadCard` (the branch's feature card with the lead added, once its `pr` is recorded). `knowledge-inbox.spec.ts` polls `settledTip` before keeping the tip, and `leadFeature` polls `leadCard` before committing. No wait was raised; each new poll uses the suite's usual 30 s. No product code changed.
- **BUG-72: a failed e2e git step says what moved the branches.** `draft-project.ts` `git()` adds the HEAD and branch reflogs, the latest commits on every ref (author, time, message) and every ref to the error. This is BUG-67's soak dump kept for good. It goes in the error message, not a file, so it shows in the failure without Playwright.
- **BUG-72 tests.** `apps/desktop/test/branch-cards.test.ts`. The two helpers were first extracted with the specs' old behaviour, and all three tests failed: the tip before the settle commit was `34b43cc…`, not null; the lead card before the PR record was the stale card, not null; and the lead card after it had no `pr`. With the fix they pass. A fourth test covers the dump.
- **BUG-73: no slow Start has been seen since the step timings landed.** Every Windows E2E run since BUG-67 merged passed, and the app logs (`e2e-windows-traces`) are uploaded only when a job fails. The one slow Start in a saved log, "feature.start answer took 1315 ms" in run 49417031032, ran code (8d5791e8) from before the step timings. Reading `feature-start.ts` again found no untimed wait before the branch: the lane wait and every step are logged at `SLOW_MS`. One lane holder can be slow: merge-settle's `cardOnBranch` fetches from the remote inside the lane. A Start behind it would log "waited N ms for other card writes", so it isn't silent. Nothing was changed for BUG-73; it stays In Progress, waiting on a run that shows the wait.

### Review fixes (PR #151)

- **Card files are found as the app finds them.** `branch-cards.ts` matches a card by `idFromFileName` under `CARDS_DIR`, as `merge-git.ts` does, so a card with no slug (`STORY-3.md`) is found. A regression test failed on the old `startsWith` match ("expected null").
- **The polled value is the one used.** Each journey keeps what its poll returned instead of asking again and casting.
- **A poll's git reads don't dump.** `tryGit` returns null when a step that may fail fails, with nothing more run. The branch-cards predicates use it, so a retried read never runs the dump. `git()` keeps the dump for steps that shouldn't fail. It stays eager rather than lazy, because the side worktree where the BUG-72 commit failed is removed before the error is reported.
- **A detached HEAD is said as such.** `whatMoved` passed symbolic-ref's error text to `reflog show`. It now says "HEAD is detached". A regression test failed on the old dump.
- **Filed, not fixed: BUG-77.** `place` in `merge-git.ts` checks for a checkout and then moves the branch with `update-ref`. A checkout made between the two gets the branch moved under it.
- **BUG-73's evidence.** PR #150 uploads the e2e logs on every run. Once it merges, a slow Start in a passing Windows run will be kept.

## 2026-12-16 — BUG-76: a setup check that never reached the server is asked again (developer)

- **Cause, from the trace: the page's first connection to the server failed.** Run 49591548528's window trace holds
  one console error at launch: the WebSocket failed with `net::ERR_NO_BUFFER_SPACE` (Windows' WSAENOBUFS). Every call
  waiting on that connect rejected. Watches try again after `REWATCH_MS`, so the app came back, but the setup status
  is asked once per project, and `serverSetup.status` turns a transport failure into `{ state: "error" }`, which shows
  the page. The trace proves the connect failed; the code shows the path from there to the page. The status answer
  isn't in the trace.
- **A transport failure is no answer about the project.** `unreachable(error)` (server-client.ts) is true for the
  client's own two transport messages, the server unavailable and the connection lost. For those, `useProjectSetup`
  shows no page and asks again after `REWATCH_MS`, as a dropped watch does, until the server answers. An error the
  server answers (a missing folder, git refusing the folder, not an open project) still shows the page with its reason
  and Try again, as STORY-42 has it. Work's list already says when the server can't be reached, so no setup page is
  needed for that.
- **Rejected: retrying a failed connect inside the server client for every call.** It would cover every one-shot call,
  but it changes how each caller fails when the server is really gone, and the setup status was the one call whose
  failure was kept on screen. No other one-shot call is known to keep a failed connect.
- **Regression test:** client `setup-status-retry.test.tsx`, the real hook, bridge and client; only the socket and the
  clock are faked. On the old code the page showed after the failed connect ("expected { …(10) } to be null").
- **After review: every failure to reach the server carries one of the two messages.** The client's `send` maps the
  host failing to hand out the endpoint, a socket that can't be made or opened, to the server unavailable, and a socket
  that is closing or refuses the frame to the connection lost. Before, those reached callers as other text, so
  `unreachable` missed them. The client still doesn't retry a one-shot call; it only says why the call failed.
- **Work says the server can't be reached without calling the project empty.** Until a list has come for the folder,
  Work shows the error alert alone, not "No cards yet." beneath it. `useWorkList` tracks whether the watch has ever
  sent a list; the `WorkUpdate` the bridge sends is unchanged.
- **BUG-79 filed, not fixed:** a late close from an old socket clears the client's current socket.
- **After re-review: only a list the server sent says UAT is off.** `useUatApp` moved the UAT view back to Work on the
  empty list that comes with an error-first update, the same flaw as the setup check. It now waits for `listed`. The
  transport errors keep the original failure as `cause`, with the same message, so logs still show what went wrong.

## 2026-12-16 — BUG-77: a card write can move a branch under a checkout made at that moment (developer)

- **Fix: look again after the move, and move back (ADR 0069).** `place` moved out of `merge-git.ts` into
  `branch-place.ts` (merge-git was over 300 lines). Where it found no checkout and moved the branch with
  `update-ref <new> <old>`, it now lists the checkouts again. A checkout of the branch found then whose index doesn't
  already have the new commit's files (`diff-index --cached --quiet <new>`) gets the branch moved back with
  `update-ref <old> <new>`, through `moveRefs`, and the write answers "checkedOut" when bare, else "busy", with nothing
  changed, as a checkout found first would. A checkout that read the branch after the move has the new files, and the
  write stands. No lock, no wait, no sleep.
- **Rejected:** a worktree-aware git (`branch -f`, `fetch .`), which looks and writes the same two steps inside git and
  takes no `<old>` guard; and a lock Featra's own checkouts take, which the user's and the agents' git never take.
- **What remains:** a `git checkout`/`git switch` of the branch in an existing worktree that reads the branch before
  the move and writes its HEAD after the second look (git writes HEAD last and holds no lock on the branch). Git offers
  no way to exclude it. `git worktree add` writes HEAD before its files, so it is found. If the move back is refused,
  the branch is read again: moved on from the new commit with it still in its history (the new checkout committed on
  top), the move stands ("made") and that commit is the user's; back at the old commit, the write is refused; anything
  else, the branch still at the new commit included, throws rather than answer "made" (see the review fixes below).
- **Regression test:** server `merge-git-late-checkout.test.ts`, real git, with the git run standing in for the user:
  it runs `git worktree add` of the branch just before Featra's `update-ref` (no timing, no sleeps). Before the fix
  both refusal tests failed with `expected 'made' to be 'busy'` and `expected 'made' to be 'checkedOut'`: the branch
  moved under the new checkout. The "moved back refused" test also failed (no move back was made); the "checkout just
  after the move" test passed before and after, and keeps the move back from undoing a checkout that has the new files.
- **CHANGELOG:** Fixed, checking a feature's branch out as Featra saved a card on it could undo the save.

### Review fixes (PR #153)

- **A refused move back is never "made" by default.** `whileLocked` also returns a failure after its retries while the
  ref stays locked, and at once for any refusal that is neither a lock nor a moved ref; the branch is then still at the
  new commit under the late checkout. `place` now reads the branch again: "made" only when it has moved on from the new
  commit and still has it in its history, refused when it is back at the old commit, else it throws. Test: the git run
  refuses the second `update-ref`; before the fix it failed with `promise resolved "'made'" instead of rejecting`.
- **Only the paths Featra's commit changed decide whether a checkout moved with it.** A `git switch` carries the
  user's staged files, so comparing the whole index moved the branch back under a checkout that already had the new
  files, leaving the card staged as a change. `place` now compares `diff-index --cached --name-only <new>` in the
  checkout with `diff-tree --name-only <old> <new>` (two lists, not a pathspec, so a merge's many paths never reach
  the command line). Test: a switch of the main checkout, with another staged file, just after the move; before the
  fix it failed with `expected 'busy' to be 'made'`.
- **A checkout git can't run in counts as not moved.** A folder removed since `worktree list` made git fail to start
  ("Git isn't installed or isn't on the PATH"), which rejected the write after the branch had moved. It is caught, as
  `git-checkout.ts`'s `rebasing` does, and the branch is moved back. Test: the late checkout's folder is removed before
  the second look; before the fix it failed with that error.
- **Not done: fast-forwarding the late checkout after the move back** (optional in review). The card's criterion asks
  for "busy" or "checkedOut" with nothing changed, the existing tests assert that, and trying the write again takes the
  found-checkout path, which fast-forwards.
- `place`'s JSDoc names the late-checkout refusal and the throw.

## 2026-12-16 — BUG-78: a hung check holds a shared runner slot (developer)

- **Dev Lead's choice: all three remedies** (ADR 0070). A replaced run stops at once; one slot per card and cards take
  turns, with no slot kept apart for long runs; a project sets its own run limit.
- **A replaced run is stopped through an `AbortSignal`** that `check-requests.ts` gives each run. The run says what
  replaces it (`supersededWhen`): any newer request for a story (its run is stale then); for a bug, a newer request
  only once its own commit moved, since most of a bug's requests are card commits that leave its own commit alone.
  Its commands are killed with `runCommand`'s existing kill (process tree); a run still waiting leaves the line
  unstarted. It records nothing.
- **The runner moved to `check-runner.ts`** and owns the run limit's timer, through injectable timers (`checkTimers`),
  so tests move a manual clock instead of waiting ten minutes.
- **Per-project limit: `checkTimeoutMinutes` in `.featra/config.yaml`**, a whole number from 1 to 60; unset means ten
  minutes. No UI. It applies to feature checks too, which run the same kind of command. (First 240; the review capped
  it at 60, below.)
- **A story's burst of requests now runs its command once.** `story-checks-run.test.ts`'s burst test expected two runs
  (the stale one ran out, then one more); with decision 1 the run in flight is stopped before its command starts, so
  it now expects one. This is the spec changing with the Dev Lead's decision, not an assertion weakened.
- **Fail-first:** with the old runner and source, the new tests failed: card two's run never started while card one
  held a slot ("expected +0 to be 1"), no limit timer was set, the project's limit was never armed, a stopped run and a
  bug's or story's replaced run were never stopped (test timeouts), and `checkTimeoutMinutes` was unknown ("expected
  undefined to be null").
- **CHANGELOG:** Fixed, a hung check no longer holds up other cards' checks.
- **Review of PR #155** (Dev Lead's findings, one commit with the ADR's renumbering to 0070):
  - The per-card rule changes nothing in production today: `check-requests.ts` already keeps a card to one run, so one
    hung card held one slot before this PR too. Kept as a runner-level guarantee for future callers; ADR 0070, the card
    and the runner's tests now say so, and the CHANGELOG line no longer claims cards take turns. The gain is stopping
    replaced runs and the per-project limit.
  - The burst test stays at one run. A new story test guards coalescing: once a hung run has started, a burst of three
    newer requests stops it and runs once more (before + 2).
  - Feature checks use the shared `limitedRun` on the injectable timers (`checkTimers` through `createFeatureEnd`).
  - `checkTimeoutMinutes` is capped at 60, not confirmed: the committed config can be changed by a clone or an agent,
    skipping `checkCommand`'s trust step, and only lets a confirmed command run longer. One `isWholeMinutes` helper
    serves it and `prRefreshMinutes`.
  - A bug's run stops only when its own commit is another commit or its card is gone (`ownMovedFrom`), never on a
    failed project read or an unreadable commit.
  - `close()` aborts every run in flight, so a run waiting for a runner slot never starts after it.
  - Filed BUG-80: a process that escapes the killed tree keeps the output pipes open and the slot held (pre-existing).
  - Fail-first, against the first-round source: close with a run waiting and the feature's limit timed out in 60000
    ms; the 60 cap "expected function to throw an error, but it didn't". The failed-read tests ran against a copy of
    the old predicate (a failed read counted as moved): "expected true to be false".
- **Re-review of PR #155:**
  - The story test of a burst after a started run counts commands, so it can't catch coalescing lost the likely way
    (pending kept as a counter: each queued request gets a pass, but `supersededWhen` stops runs 2 and 3 before their
    command). Kept as it is; a check-requests unit test now counts how often the checks execute: one held run, three
    requests while it is held, exactly two executions. Against the counter copy: "expected 4 to be 2" (the story test
    passed against that copy).
  - `ownNow` became `ownMovedWhen` in check-evidence.ts (bug-checks.ts is at its size limit), so its wiring is tested:
    a newer request while the project can't be read reads once, answers not replaced, and the run isn't stopped.
    Against a copy of the old predicate: "expected true to be false". The real services have no seam for a failing
    scan (a watched project's failed scan reuses its last one), so the test drives the real read and requests directly.
  - The BUG-79 card was renumbered BUG-80: #154 filed a BUG-79 first.

## 2026-12-17 — BUG-80: a check's escaped grandchild keeps its runner slot (developer)

- **Cause confirmed with real processes.** `runCommand` resolved a run on the child's `close`, which waits for every
  holder of its stdout and stderr. A grandchild started through a launcher that has already exited (out of
  `taskkill /T`'s reach) in a session of its own (out of the process group's) keeps them open, so a run killed at its
  limit or stopped never ended, and `check-runner.ts` never freed its slot.
- **Fix in `runCommand`, not the runner**, so card, feature and dev-server runs all get it: once a run is killed (its
  limit, a stop, the app closing) it ends when the command's own process exits (`exit`), or at once if it already had,
  and destroys its pipe streams. A run nobody killed still ends on `close`, so its output stays whole; one whose pipes
  never close is ended by its limit. The kill is unchanged (tree on Windows, process group on POSIX); a survivor runs
  on without a slot. (Corrected in the review below: on Windows orphans aren't reached at all.) No new rule, so ADR
  0070's Consequences record it rather than a new ADR.
- **Test:** `check-runner.test.ts`, at the limit and when stopped, with a real escaping grandchild, asserts the run
  ends, the grandchild is still alive (the premise), and card two's check gets the only slot. Under vitest on Windows
  an unref'd detached child kept its launcher from exiting, so the launcher calls `process.exit`.
- **Fail-first:** both tests timed out at `await run` ("Test timed out in 30000ms", hang guard set to 30 s).
- **CHANGELOG:** Fixed, a check that left a background process no longer keeps other checks waiting.
- **Review of PR #157:**
  - On Windows the kill doesn't reach orphans: `taskkill /T` finds only the tree hanging from a live process, so a
    process whose parent had exited survives. Only POSIX's group kill still reaches orphans. ADR 0070, the card and
    the entry above are corrected.
  - A killed run waits `CLOSE_GRACE_MS` (300 ms) after its own process's exit for the pipes to close before it ends,
    so the last of its output isn't dropped. On real timers: `runCommand` has no injectable timers (its own limit uses
    `setTimeout`), and a grace on the runner's manual clock would leave a killed run waiting for a hand-moved clock.
    Test: an escaped grandchild prints a last line as soon as the check's process is gone, then lets go of the pipes.
    Ending on `exit` lost it every time, on Windows and on Linux (WSL): "expected '' to contain 'last words'". A test that killed
    a check with its last line still unread in the pipe passed either way on Windows and Linux (the data's readiness
    comes before the exit's), so it wasn't kept.
  - A killed run's `done` now means only its own process is gone, not its whole tree; ADR 0070's Consequences say what
    that means for dev servers, preview installs and feature checks that remove their folder after it.
  - `stop` does nothing once the run has ended, and on Windows doesn't run `taskkill` once the command's own process
    has exited, as its id may be another process's by then. A `current()` helper builds the output.
  - `Promise.withResolvers` stays out: the TypeScript target is ES2023, whose lib lacks it.
  - The test left a `featra-runner-*` folder behind per escaped-grandchild test on Windows: the grandchild's working
    folder was the card's. It now starts in the temp folder, quits once the card's folder is gone, and its cleanup is
    armed before the test waits for it. The last-line test also waits for card two's check, whose folder its running
    check would otherwise hold. Four runs on Windows left the folder count unchanged, as did Linux (WSL).

## 2026-12-16 — BUG-79: a late close from an old socket drops the new connection (developer)

- **Cause, confirmed in the code.** A failed connect fires "error" and then "close". The "error" rejects the connect,
  and `send`'s catch clears `socket`, so the next call opens a new socket before the old "close" arrives. The "close"
  listener cleared `socket`, failed every pending call with the connection lost and dropped every watch, whichever
  socket closed, so it took down the new connection.
- **Fix: only the open socket in use drops the connection.** The client keeps `live`, set when a socket opens. A close
  from any other socket returns at once. A socket that closes before it opens also rejects its connect (a no-op after
  "error"), so a close with no "error" first still fails the call and lets the next one connect, as clearing `socket`
  did before. No wait, no sleep. `close()` clears `live` too (see the review fixes below).
- **No ADR:** it keeps ADR 0015's rule (a dropped connection fails pending calls and the next call reconnects) and only
  says which socket counts.
- **Regression test:** client `server-client-stale-close.test.ts`, the real client with only the socket faked. Before
  the fix: the call on the new socket rejected with "Lost the connection to Featra's local server. Try again.", the
  watch lost its push ("expected [ 'answer' ] to deeply equal [ 'answer', 'push' ]"), and the close-before-open test
  timed out: the old code left that call waiting for good, and the guard alone would have left the next one waiting too.
- **CHANGELOG:** Fixed, a failed attempt to reach the local server no longer drops the next connection. Worded "could
  rarely drop": in Chromium a failed connect's "error" and "close" come back to back, so the window is small.

### Review fixes (PR #156)

- **`close()` left its socket `live`, and any socket's "open" made it `live`.** Latent (no shipping caller uses
  `close()` today), but the first round turned a failure into a hang: after `close()`, the old socket's close landing
  before the new one opened cleared `socket`, so a later call opened a third socket and the second one's close was
  ignored, leaving its calls waiting for good; and an old socket's late "open" took `live` from the new one, so its
  close failed the new socket's calls.
- **Fix: a generation per connect.** Each connect takes the next number, and `close()` takes one too. A socket's
  "open" makes it `live` only while its connect is still the newest; `close()` sets `live` to null. `send` fails a call
  with the connection lost when the socket it awaited isn't open or isn't `live`, so a call that was waiting on a
  connect `close()` cut off fails instead of being sent on a socket whose close will be ignored. A connect that fails
  late clears `socket` only if it is still that connect's attempt, so it can't drop the newer connect's socket.
- **Tests** (same file): "close() and then a call", with the old socket's close landing before the new socket opens,
  and after it, with a call waiting on the connect `close()` cut off; a connect `close()` cut off failing late; an old
  socket's late "open". The close-before-open test moved to its own block; `next()` is now `openSecondSocket()`.
- **Fail-first,** against 1220be14's `server-client.ts`: all four new tests failed, each stopped
  by the hang guard. The old close before the new open and the late failed connect: the next call opened a third
  socket, so `expect.poll(() => ws.sent.length).toBe(2)` never held. The call cut off by `close()` never settled
  (`expect.poll(cutOff).toBe(SERVER_LOST)`). The late "open": the call on the new socket was failed by the old
  socket's close, so `expect.poll(waiting).toBe("resolved")` never held.

## 2026-12-17 — BUG-81: Start waits on git fewer times (developer)

- **Cause, from run 49971151895's logs: Start was slow, not lost and not failed.** `main.log` of
  `send-annotations.spec.ts` has `draft.approve answer took 2459 ms` at 03:59:49.787 and
  `Start FEAT-2: reading git took 2818 ms` at 03:59:52.610, and nothing after. The trace puts the Start click at about
  49.35 (mapped through Approve's click and its logged answer time), so Start waited about 0.4 s in the card lane
  behind Approve, read the cards at once, then spent 2.8 s on four small git reads. Its commit step had not finished
  when the poll gave up at about 53.4 (a step of 1 s or more is logged when it ends). The window screenshot shows Start
  greyed out, in flight, and no error. The runner was starved at that moment: the same app's server was blocked for
  630 ms just before, and the next test's for 1,458 ms. None of the run's other 127 app logs has a slow Start.
- **This is the slow Start BUG-73 waits for.** The step timings name "reading git": a step, not the wait behind other
  card writes or a queued scan. Nothing in it waits on anything but git, so the time is git processes starting slowly.
- **Featra's part: twelve git processes, one after another, before the branch.** Reading git ran four, the commit seven
  (parent, git folder, read-tree, hash-object, update-index, write-tree, commit-tree), and the branch one. At about
  700 ms a process, that is over 8 s. Git commands that don't need each other's answers now run together:
  - `feature-start.ts` `readGit`: the base branch, the feature on it and one `for-each-ref` of `refs/heads` and
    `refs/remotes` (was two) start at once. Refusals are checked in the same order as before, with the same messages.
  - `card-commit.ts`: the parent's `rev-parse` (in `commitCard`), the git folder and every file's `hash-object` start
    at once (eight blobs at a time at most), and the new files go into the index in one `update-index` (was one per
    file). Every caller of `commitCard` and `commitWithCard` gets it (story spawn, merge, hand-in).
  - Seven waits on git before the branch now. Even so, at that run's pace Start would have taken about 5 s, so a
    runner as starved as that one can still miss the 5 s poll; no wait was raised. That risk is tracked under BUG-73,
    whose card now records this run as the slow Start its first criterion asked for.
- **Rejected:** a longer poll in the journeys (the card forbids it); `git fast-import` to make the commit and the branch
  in one process (it would advance a branch somebody else just made rather than refuse it, and changes ADR 0024's
  plumbing for every card commit); waiting in the journey for the Start button to go away (the same 5 s, the same
  slow git).
- **Regression test:** server `feature-start-git-rounds.test.ts`, real git, scanner, review and start; the only fake is a
  watch on `execFile` that notes whether each git started while another was still running. It counts Start's waits on
  git from the first read of the base branch to the `update-ref`. Fail-first, against 967c0e41's `feature-start.ts`
  and `card-commit.ts`: "AssertionError: expected 12 to be less than or equal to 7".
- **CHANGELOG:** Fixed, starting a feature on a busy computer waits on git less.

### Review fixes (PR #158)

- **The cards say what is left.** BUG-81's Notes name the risk above, and BUG-73's card records run 49971151895 as its
  slow Start (its first criterion ticked; status and the second criterion unchanged). The two cards name each other.
- **Index entries go on standard input.** `update-index --add -z --index-info` reads one NUL-ended entry per file, so
  a hand-in of many files can't reach Windows' command-line limit. `--force-remove` still runs first, and a path given
  twice still takes its last entry. `--add` comes before `--index-info`, which adds a new path only with it.
- **At most eight `hash-object`s at once** (`HASH_AT_ONCE`), in batches. Start writes one blob, so its count stays at
  seven waits; the rounds test still passes.
- **A test of a commit's many files** (re-review): server `card-commit-files.test.ts` commits a card with eleven
  files, past `HASH_AT_ONCE`, one at `docs/a b/é.md`, with real git, and reads every path and text back from the tree.

## 2026-12-17 — BUG-82: tests on real git or a real server ignore the slow timing lines (developer)

- **Cause: the tests read the log the slow timers write to.** `timed` (slow-log.ts, BUG-46) writes `<what> took N ms`
  for a work scan (`Work scan with git`, `Work scan without git`) or a page request's answer (`work.watch answer`, ...)
  that took `SLOW_MS` (1 s) or more. Tests that run real git or a real server, and assert what was logged, failed when
  a busy computer made one slow.
- **Scope, found by running the whole server suite with `SLOW_MS` at 0** (every timing logged) rather than by reading:
  twelve files. Scans: `work-watch.test.ts`, `work-watch-handles.test.ts`, `work-watch-late.test.ts`,
  `work-watch-settle.test.ts`, `services-git.test.ts`. Answers (and scans): `ws-work.test.ts`, `ws-server.test.ts`,
  `ws-roles.test.ts`, `ws-chat.test.ts`, `ws-chat-list.test.ts`, `ws-chat-restore.test.ts`, `ws-chat-working.test.ts`.
  The sweep's other failures (`merge-settle-timing`, `auto-merge`, `auto-merge-fails`, `story-merge-github`) were
  `Settling STORY-1: ... took 0 ms` lines: those tests already fake the clock (an injected clock, or
  `story-merge-world.ts` stubbing `performance.now`), so their steps take 0 ms and only the forced threshold of 0 logged
  them. They don't depend on the computer's speed and are unchanged.
- **Fix: those tests' log drops exactly the scan and answer timing lines.** `slow-log.ts` builds the line in one place
  (`slowLine`); `work-watch.ts` names its scans (`scanName(withGit)`) and `ws-server.ts` its answers
  (`answerName(method)`). The test helper `test/untimed-log.ts` builds the set of timed names from those and
  `SERVER_METHODS`, and `untimedLog(logged)` keeps every line but `slowLine(name, ms)` for one of them at `SLOW_MS` or
  more. A timing of any other name (a Start or a settle step) and every failure line are kept. Every assertion is
  unchanged; only the log handed to `createWorkWatches`, `createServices` and `startServer` changed.
- **Why not fake the clock:** it would work. `story-merge-world.ts` already stubs `performance.now` for its files, and
  `timed` reads it by default. The filter was kept because these tests stay on the real clock, as the app runs, and one
  helper covers the twelve files with the same one-line change each. A frozen clock would also hide what the
  forced-slow proof below shows: that the timing lines are written and dropped, and nothing else is.
- **Fail-first:** `SLOW_MS` at 0 for the run, the twelve files at main's version: "Test Files 12 failed (12), Tests 28
  failed | 21 passed (49)", e.g. `work-watch.test.ts > asks git again when a branch changes`: "AssertionError: expected
  [ …(9) ] to deeply equal []", and the BUG-25 settle test: "expected [ …(4) ] to deeply equal [ Array(1) ]". The
  fixed twelve, with the helper's own test, `SLOW_MS` still 0: "Test Files 13 passed (13), Tests 51 passed (51)".
- **Still guards:** `SLOW_MS` at 0 and a temporary `log("stray line")` after each scan and before each answer: the
  fixed twelve gave "Tests 28 failed | 21 passed (49)", the same 28, e.g. "AssertionError: expected [ 'stray line',
  'stray line' ] to deeply equal []". All temporary edits were reverted.
- **Unit test:** `untimed-log.test.ts` checks the helper knows both scans' and an answer's timing at a slow time, and not
  a quicker time, another name's timing, or a failure line ending like a timing; and that it keeps a settle step's
  timing and a failure line.
- **Review (PR #159):** the first version covered only the four work-watch files and kept `isSlowLine` in
  `slow-log.ts`; it now lives in the test helper, so the product exports only `slowLine`, `scanName` and `answerName`.
  `scanName(reuse === undefined)` says what the scan does.
- No CHANGELOG line: tests only.

## 2026-12-18 — BUG-83: the app's main process logs its stalls and slow badge calls (developer)

- **Cause, from run 50099488883's trace: the notification was late, not the count.** `inbox.spec.ts:48` is before the
  answer: it checks that the notification came before the 3 s Inbox wait, while the entry still reads "Inbox". Enter
  sent the message at 16:25:24.755. The next read of the shown notifications, through Electron's main process, started
  at 24.87, took 3,995 ms and came back empty; the page's screencast has no frame from 24.791 to 28.896. The read at
  about 29.12–29.13 (24.87 + 3.995 + the poll's ~256 ms gap) had the notification, and line 48 then read "Inbox1, 1
  waiting": the item had reached the Inbox on time. The server was not held (no "blocked for" line; its stall check
  would log 500 ms), and `main.log` has nothing after "Server: Page connected". So the answer reaching the server, the
  server clearing it and the count being sent again are not involved; the main process stopped for about 4 s as the
  request arrived.
- **What held main is not in the logs, because main logged no timings.** At that moment main takes the page's request
  (in an e2e run it only records the notification) and the server's waiting count, which sets the taskbar overlay
  (`setOverlayIcon`, the run's first) and the tray icon and tooltip. Those are synchronous calls into Windows' shell on
  main's one thread, and the only Featra calls on main at that moment that go into the Windows shell: the likely cause,
  not a proven one. The reviewer noted that 3,995 ms is close to a 4 s `SendMessageTimeout`-style shell call
  (`Shell_NotifyIcon`, the tray). The runner was busy: the test before logged "The server was blocked for 1430 ms", and
  the one after next 2124 ms.
- **Change: main logs what holds it, as the server does (BUG-46).** `slow-log.ts` (now exported as
  `@featra/server/slow-log`) gains `timedSync`, and `watchStalls` names the process (`who`, default "server"). Main
  runs `watchStalls(log, { who: "app" })`, "The app was blocked for N ms", and stops it in `before-quit` before logging
  "Quitting", so that stays the log's last line (`menu.spec.ts`, `tray.spec.ts`). `createBadge` times its OS call
  ("Setting the badge took N ms") and `createTrayBadge({ log })` the tray's ("Setting the tray icon took N ms"), at
  `SLOW_MS` (1 s) or more.
- **Not changed:** the journey. It checks what the user sees, the notification before the count, and at the journey's
  3 s Inbox wait the user would have seen them the other way round (at the default 10 min wait a 4 s stall would not
  show). No wait was raised. No product change to the notification or the badge either, since the blocking call isn't
  proven; the card leaves its second criterion open until a run logs it.
- **Rejected:** checking line 48 against timestamps instead of the page (the notification really was late, so it fails
  the same way); a longer Inbox wait in the journey (raises a wait); calling the badge after the notification (the
  server's count and the page's request reach main by different routes, so no order can be promised).
- **Fail-first,** against 08fcde76's `slow-log.ts`, `badge.ts` and `tray-badge.ts`: "Tests 3 failed | 22 passed
  (25)": `slow-log.test.ts > names the process it watches`: "AssertionError: expected "vi.fn()" to be called once with
  arguments: [ 'The app was blocked for 4000 ms' ]"; `badge.test.ts > logs setting the badge when it took SLOW_MS or
  more`: "AssertionError: expected [] to deeply equal [ …(2) ]"; `tray-badge.test.ts > logs setting the tray when it
  took SLOW_MS or more`: "AssertionError: expected [] to deeply equal [ Array(1) ]". After: "Tests 25 passed (25)".
- **Review fixes (PR #160):** the card's title, Description and first criterion now say the notification was late,
  and the times above are corrected. `watchStalls(log, { now, who })` takes an options object and returns `{ stop,
  resumed }`; main calls `resumed` on `powerMonitor`'s `resume`, so the one check after sleep isn't logged as a stall.
  The tray's calls are timed one by one, so the log names the exact one: "Drawing the tray icon's dot", "Setting the
  tray icon", "Setting the tray tooltip". Help > Troubleshooting's restarts call a new `quiet` step (main's
  `stalls.stop`) before their log line: they wait on the log's write, and a stall logged then would break
  `menu.spec.ts:233`'s `/Cache cleared; restarting\n.*Quitting\n$/`, which stays as it is. Fail-first, against these
  files before the fixes (`troubleshoot.ts` without `quiet()`, `watchStalls` without the skip, the tray timed as one):
  "Tests 4 failed | 14 passed (18)": `slow-log.test.ts > skips the one check after the computer wakes from sleep`:
  "AssertionError: expected "vi.fn()" to not be called at all, but actually been called 1 times";
  `tray-badge.test.ts > names drawing the dot and setting the tooltip apart`: "AssertionError: expected [ Array(1) ]
  to deeply equal [ Array(1) ]"; both `troubleshoot.test.ts > … stops the app's stall watcher before its restart
  line`: "AssertionError: expected '… Cache cleare…' to match /Cache cleared; restarting\n$/" (and the same for "App
  data reset"). After: "Tests 31 passed (31)".
- **Repeat run, no repro:** soak run 50358358865 on Windows, `--repeat-each 25` over `inbox`, `knowledge-inbox`
  (matched by the `inbox.spec.ts` filter), `taskbar-badge` and `tray`, at 21db653c plus one throwaway commit that kept
  every launch's log (branch `claude/bug-83-repeat`, never a PR, deleted; ci.yml untouched): 300 passed, 0 failed, 175
  launch logs. None has "The app was blocked for" or a slow "Setting the badge", "Drawing the tray icon's dot", "Setting
  the tray icon" or "Setting the tray tooltip" line; the only slow lines are the server's (`knowledge.approve` 1.8–2.9
  s, `draft.approve`, `feature.start`, a card commit). No call is named, so no fix is made: criterion 2 stays open, and
  the next Windows failure's `main.log` should name it.
- **Re-review fix:** on waking, the overdue check can run before `resume`, so main also hooks `powerMonitor`'s
  `suspend` to `stalls.suspended`: no check is logged until `resumed`, which still skips the next one. Fail-first, with
  `suspended` doing nothing: "Tests 1 failed" (`slow-log.test.ts > skips the overdue check that runs before the wake
  event`: "AssertionError: expected "vi.fn()" to not be called at all, but actually been called 1 times"). After: "Tests
  11 passed (11)" with `troubleshoot.test.ts`.
- No CHANGELOG line: log lines only.

## 2026-12-20 — BUG-34: every git write waits for a held lock (developer)

- **Cause.** BUG-31 made Approve wait for a held lock and PR #140 made `place`'s publish wait, each with its own loop
  and rule; every other git that writes the index or a ref ran once. Git refuses at once when another process holds
  the lock: `index.lock` for `restore` and `rm --cached`, the ref's lock for `update-ref` (create, move, `-d`),
  `branch -D` and `worktree add` (a new branch's, or the checked-out branch's for HEAD). A held lock also fails with
  exit 1 (`update-ref -d`, `branch -D`, `worktree add` of a branch) or 255 (`worktree add -b`), and `worktree add`
  prints "Preparing worktree" first, so BUG-31's rule (exit 128, a lock named on the first line) misses them; checked
  with git 2.55 on Windows. `worktree remove --force` takes no lock. A merge that stayed locked was then said as
  "has local changes in the way. Commit or stash them".
- **Fix: one patient run, one rule, one schedule** (server `git-run.ts`). `runPatiently(run, dir, args, waits)` runs
  git once, then again after each of `LOCK_WAITS` (20 × 100 ms, PR #140's `BUSY_RETRY`) while `lockHeld(args, r)`:
  a quoted lock file anywhere on stderr, or a file Windows holds ("unable to rename/write", "permission denied",
  "busy", "not empty"), never a ref that moved ("but expected", "reference already exists"). A command that runs a hook
  before it writes (`commit`, `am`, `rebase`, `cherry-pick`, `revert`, a merge that isn't `--ff-only`) keeps BUG-31's
  `lockedOut`, so its hooks never run twice; a command that reaches a remote doesn't count "Permission denied".
  `moveRefs`, which every ref or worktree write already goes through (ADR 0066), runs it, so `place`, abandon's
  delete, Start's branch, a story's branch, worktree and late card, `branch -D`, a preview's checkout and
  `worktree remove` all wait. `repo-git.ts`'s `restore` and `rm --cached` run it too. `whileLocked` and merge-git's
  `removeFolder` loop are gone (their cases are in `lockHeld`); `runGitPatiently` is `runPatiently` with a command.
  Draft review hands `mustMove` its plain git and its `lockWaits`, so the commit isn't waited for twice.
- **A lock that never clears.** `mustMove` throws `GitBusy` (a `GitFailure` whose message is `GIT_BUSY`, "Git is busy.
  Try again in a moment."), so Start says "Couldn't start FEAT-2; nothing was changed. Git is busy. Try again in a
  moment." and a story's start "Couldn't start STORY-10. Git is busy. …". `place` throws `ApiError(GIT_BUSY)` instead
  of answering "busy", so merge, abandon, filing a bug, a feature's card and the Inbox say it rather than "commit or
  stash"; as an `ApiError` an auto-merge tries again later. Discarding a copy says "Can't discard the copy: Git is
  busy. …". Approve's message now builds on `GIT_BUSY`, same words.
- **Not slower when git is free:** the first run is as before; the waits start only after a held-lock failure.
- **Rejected:** a lock-aware wrapper per call site (the list drifts, as it had since the card was filed); keeping two
  schedules (BUG-31's 50 ms–1.6 s backoff, ~3 s, and PR #140's 2 s); throwing `GitBusy` from `place` (an Error, not an
  `ApiError`, so auto-merge would stop trying); at first no ADR, since ADR 0066 already routes every ref write
  through `moveRefs` (review asked for one: ADR 0071, below) (ADR 0068's pointer to `whileLocked` now names `runPatiently`).
- **Regression tests** (server; real git, real lock files): `git-locks.test.ts` (publish by fast-forward and by
  `update-ref`, a lock that never clears, a merged story's `branch -D`, abandon's `update-ref -d`, `restore`, `rm
  --cached`, `worktree add -b` through `moveRefs`), `feature-start-locked.test.ts` (Start waits; a lock that stays)
  and `story-spawn-locked.test.ts` (a story's new branch and a late story's feature branch stay locked). The git run
  lets the lock go once Featra's first try has failed (no timing); `createRepoGit` and `createFeatureStart` take the
  platform's git as `createMergeGit` does. `merge-git-lock.test.ts`'s never-let-go test now calls `runPatiently`, its
  assertions as they were.
- **Fail-first,** against origin/main (01010442): "Tests 9 failed | 3 passed (12)". `feature-start-locked > waits for
  the lock`: "Error: Couldn't start FEAT-2; nothing was changed. git update-ref failed: fatal: update_ref failed for
  ref 'refs/heads/feature/2-shaping': cannot lock ref …"; `> a lock that stays`: the same text, expected "… Git is
  busy. Try again in a moment."; `git-locks > branch -D`: "expected { …(2) } to deeply equal { remains: [], removed:
  true }"; `> update-ref -d`: "expected 'The branch topic is still there.' to be null"; `> restore`: "Error: git
  restore failed: fatal: Unable to create '…/index.lock': File exists."; `> rm --cached`: "Error: git rm failed: …";
  `> worktree add -b`: "expected 255 to be +0"; both `story-spawn-locked` tests: "Couldn't start STORY-10. git
  worktree failed: Preparing worktree (new branch …) fatal: cannot lock ref …" and "Couldn't start STORY-40. git
  update-ref failed: …". The publish tests that wait passed before (PR #140); the one whose lock never clears failed
  once it checked for a failure: "AssertionError: expected null to be an instance of Error". After: "Tests 29 passed
  (29)" with `merge-git-lock`, `git-run-patient`, `draft-review-locked`, `own-commits-sites` and `git-housekeeping`.
- **CHANGELOG:** Fixed, git work failing at once (or asking to commit or stash) while another program used git.
- **Review fixes (PR #162).** (1) The rule read words anywhere in git's output: a merge refused by local changes to
  `src/BusySpinner.tsx`, a worktree folder named `…-busy` and an ACL's "Permission denied" on a lock were all "Git is
  busy". A held lock is now a quoted lock file by its full path (git's `absolute_path`, in every language; a file a
  merge lists is relative), and a file held is the system's reason ending git's line. `saysBusy` leaves out
  "Permission denied", which is still waited for (Windows refuses a file so for a moment) but said in git's words.
  `GitBusy` and `ApiError` keep git's words as `detail`, which the server logs beside the refusal.
  (2) A `worktree add` whose post-checkout hook failed, printing a lock, was run again, running the hook twice, and
  "already exists" hid the hook's error. `runPatiently` no longer runs a `worktree add` again once its `.git` is there,
  `mustMove` says git's words then, and a story's start takes back a worktree git made before the hook failed.
  (3) `place` throwing broke paths that had a later try: the Done card after a PR merged on GitHub (story and
  feature) and a bug's checks record. They catch `BranchBusy` (`busyAs`) and settle later or try again as before.
  ADR 0071 records the policy. `merge-git-lock.test.ts`'s fake lock line now has git's full path ('/x/…'), its
  assertions as they were. Tests: `git-busy-rule.test.ts`, `merge-settle-locked.test.ts`,
  `feature-approve-locked.test.ts`, `bug-evidence-locked.test.ts`, and a hook test in `story-spawn-locked.test.ts`.
  Fail-first, against 94998ebf's source: "Tests 7 failed | 3 passed (10)": the three soft paths and the
  `BusySpinner.tsx` merge: "AssertionError: promise rejected "Error: Git is busy. Try again in a moment." instead of
  resolving"; the ACL lock: "TypeError: saysBusy is not a function"; both hook tests: "git worktree failed: Preparing
  worktree … a branch named … already exists" in place of the hook's error. The `…-busy` folder test, once it used an
  existing branch (with `-b` the retry failed on the new branch instead): "expected 'Git is busy. Try again in a
  moment.' to match /^git worktree failed: [\s\S]*already exists/".
- **CI and re-review (PR #162).** The two hook tests passed on Windows but not on Linux CI: they wrote the hook
  without the executable bit, which Windows ignores and git on Linux skips ("hook was ignored because it's not set as
  executable"), so `worktree add` succeeded. Shown in WSL Ubuntu (git 2.53): written as the tests did, exit 0 and no
  run; with `mode: 0o755`, exit 1 and one run. The tests now write it 0o755, as the repository's other hook tests do,
  and drop the inherited `-c core.hooksPath` (`withoutInheritedGitConfig`). The re-review: `place` said a lock git
  may not create as "busy" (local changes to commit or stash); it now throws git's words. Fail-first: "AssertionError:
  promise resolved "'busy'" instead of rejecting". "Invalid argument" left the held-file reasons (on Windows also a bad
  file name). ADR 0071 and `git-run.ts` now say that writes other than those that run a hook first read a
  reference-transaction hook's output with git's.

## 2026-12-21 — BUG-32: a setting that wasn't saved goes back, and Settings says why (developer)

- **Cause:** Settings showed each change at once and never read the save's answer. App settings: `App.tsx` sent
  `saveApp` without waiting, and main's `apply` set its in-memory settings (the close button among them) before
  `settingsStore.save`; a save that failed after JsonStore's retries rejected the IPC call, and nothing caught it.
  Project settings: a failed config or project-switches write rejected `setProjectValue`, and `ProjectPage` kept
  the value it had shown. The UAT section (`useSection.change`) put the saved value back on a refusal but never
  rendered the error. Checks, Proof, Pull requests and Roles already showed theirs.
- **Fix, host side:** `saveAppSettings` (settings-store.ts) stores first and applies only what was stored; a failed
  save applies nothing and answers `{ app, error }` with the settings still stored, read when the save failed so a save
  queued before it counts. `saveApp` now answers that
  `AppSettingsSave` instead of `void`; main tells the server only after a save that worked. `writeProjectValue`
  catches a failed write and answers what the files still hold with `saveError`. `saveError` is kept apart from
  `error` (a config file that can't be read), which disables the page: a failed save is not a broken file.
- **Fix, page side, one hook:** `useSaves` (components/settings/use-saves.tsx) runs every App page change and every
  Project Workflow change: show it, save, show what the host stored, and "Couldn't save: <reason>" over the page until
  the next change. An answer that lands after a later change started doesn't put its value back over that change. The
  setup page's workflow save reports `saveError` too.
- **Fail-first:** `save-failed.test.tsx` before the page fix: "Tests 6 failed (6)", each at its
  `findByRole("alert")` (no alert). `settings-save-failed.test.ts` before the host fix: "Tests 3 failed (3)", but
  only the project-override case failed on behaviour (`writeProjectValue` rejected with EPERM); the two app-settings
  cases failed on the import, as `saveAppSettings` didn't exist yet. After: "Tests 9 passed (9)".
- **Review (PR #163), choices:**
  - _Errors: latest answer for app settings, sticky for project keys._ Each app-settings save sends every setting,
    so it holds every change before it: the latest change's answer alone says whether they are saved, and sets or
    clears the error. An earlier failure answering after a later save stored is stale, so it says nothing. A
    project's overrides save one key at a time, so `useSaves({ sticky: true })` still shows a failure that answers
    late: that key wasn't saved whatever came after.
  - _One count of changes for all App pages._ The count lived in each App page, so a General save answering after a
    change on Appearance put the old theme back. `useAppSaves` keeps it in the App, across pages and across leaving
    Settings; a page's error is forgotten when the page goes. A Project switch calls `restart()`: saves started for
    the old project are ignored when they answer, error and stored value alike.
  - _A save that throws_ (the IPC call, main applying the settings, or reading the project back) says "Couldn't save:
    something went wrong. Try again." and reloads what is stored.
  - _No system errors on the page._ The host maps the error's code to a short reason (save-failed.ts: EBUSY, and
    EPERM on Windows only, as busy-retry.ts reads it: "another program is using the settings file. Try again.";
    EPERM elsewhere, EACCES and EROFS: not allowed; ENOSPC; anything else), since Node's messages name the user's folders. The full error goes to main.log. The copy lives
    in the client (`SAVE_FAILED_REASONS`); the browser bridge says the browser's storage refused it. The UAT section
    puts "Couldn't save:" before a refused save too.
  - _Fail-first:_ `save-races.test.tsx` "5 failed (5)" (an alert from a stale save; the theme back to System; the page
    left busy with the old project's answer; two throws with no alert), the host's reason tests "9 failed" (the raw
    message, and nothing logged), the browser bridge's raw error and the UAT section's missing prefix. After: all pass.
  - _Re-review:_ the sticky project error has its own test (key A's save fails after key B's stored: the alert stays,
    A shows the stored value), with per-write holds in the harness (`answerProjectWrite`; the settings fake moved to
    `test/settings-host.ts`). Mutation: with the sticky branch removed (`if (last()) setError(failed)`), that test
    fails, "expected [] to deeply equal [ Array(1) ]", 1 failed | 5 passed.
- **E2E:** `settings.spec.ts` makes `settings.json` a folder, so the rename that saves it fails on every platform
  (EISDIR, or EPERM after the retries on Windows), and checks Notifications goes back on with "Couldn't save:" shown.

## 2026-12-20 — BUG-68: a feature's records lost when its checkout is removed (developer)

- **Cause, confirmed by the regression test.** `writeFeature` writes the feature's card to the file where its branch
  is checked out and commits nothing there (ADR 0002's card edit). Four records went that way: the Accept recorded
  after a failed merge (`feature-accept.ts`), the changes asked, handled and dismissed (`feature-changes.ts`), and the
  Dev Lead's summary (`feature-summary.ts`). With the branch checked out in another worktree, each was only an
  uncommitted edit there, gone once that worktree was removed.
- **Fix: they commit with `commitFeature`, as UAT's writes do (ADR 0063, BUG-66).** Where the branch is checked out,
  the card is committed there, path-limited to the card; where it isn't, `commitFeature` falls back to `writeFeature`'s
  plumbing commit, so nothing changes there. A commit git refuses puts the card back and throws, as for UAT: the Accept
  after a failed merge is logged as not recorded, a changes ask answers not recorded, and a handled, dismissed or
  summary call fails with git's reason. No new helper: the callers reuse the one function.
- **No ADR:** it applies ADR 0063's rule (a record Featra makes on a feature's branch is a commit there, also where the
  branch is checked out) to four more writers; no new choice.
- **Left as it is:** the feature PR's record (`feature-pr.ts`) still uses `writeFeature` unless UAT merges the feature,
  as ADR 0063 chose. It isn't in this bug's criteria, and a lost PR record is found again: Create PR adopts the open PR.
- **Regression test:** server `feature-records-checkout.test.ts`, real repository, scanner, watches, card lane and
  services (feature-end-world and uat-world; only chats, clock and check command faked). Each test checks the branch
  out in a worktree, makes the record, expects that worktree clean, removes it, and reads the record from the branch.
  Before the fix: "Tests 5 failed (5)", each "AssertionError: expected 'M .featra/cards/FEAT-1-card.md' to be ''".
  After: "Tests 56 passed (56)" with `feature-changes`, `own-commits`, `own-commits-accept`, `feature-approve`,
  `review-watch` and `review-changes`.
- **CHANGELOG:** Fixed, records kept when the worktree with the feature's branch is removed.

### Review fixes (PR #161)

- **The refused-commit paths are tested.** `feature-records-checkout.test.ts` adds a pre-commit hook that refuses,
  with the branch checked out in a worktree. The Accept after a failed merge is logged as not recorded, the merge's
  error is still the answer, and the branch has no Accept (feature-end-world now keeps the feature end's log lines). A
  changes ask answers `{ recorded: false }` after its retry. Handled, Dismiss and the summary reject with the
  not-committed message. In each case the checkout's card is as it was and nothing is uncommitted. These behaviours are
  new, so there is no fail-first. Mutation check instead: without `commitFeature`'s restore, "Tests 5 failed | 5
  passed (10)", each "expected '---\nid: FEAT-1…' to be '---\nid: FEAT-1…'". Without its throw, the same 5 failed:
  "expected [] to deep equally contain StringContaining{…}", "expected { recorded: true } to deeply equal { recorded:
  false }", and "promise resolved … instead of rejecting" for handled, Dismiss and the summary. With both: "Tests 10
  passed (10)".
- **The not-committed message moved** from `UAT_MESSAGES` to `FEATURE_END_MESSAGES`, text unchanged, since it is no
  longer UAT's alone. `commitFeature`'s comment states the rule rather than listing callers.
- **CHANGELOG:** the line also says that if git won't take the commit, nothing is saved and Featra says why.

## 2026-12-21 — BUG-48: a session may start fetching the proxy script as it is made (developer)

- **Cause, from a net log of a failing launch (soak run 50817934766, the 14th of 27 on E2E (macOS)):** not Chromium's
  system network context, as the card guessed; it got no proxy setting and asked for nothing. The window's session
  (`featra`, made in memory at 38 ms) got the platform's PAC URL as Chromium made it, and its proxy service began
  fetching the script at once, with no request behind it. The GET reached the script's server at 41 ms, and main's
  `setProxy({ mode: "direct" })` cancelled it at 43 ms. The default session (persistent, 58 ms) did the same and was
  cancelled before it connected. The page's socket (688 ms) resolved `DIRECT`. Whether the server sees an ask is a race
  of a few milliseconds.
- **Not a product change (ADR 0073).** Electron makes a session's network context with the platform's setting and has
  no way to set its proxy first. `app.setProxy` reaches only the system's context. `--no-proxy-server` would make the
  sessions that must keep the system's setting (update check, captures, Browser pane) race the other way, and would stop
  the e2e runs from faking the platform's proxy.
- **The test checks what BUG-40 is about:** at the chat list no ask for the script is still open, and in the second
  after nothing new asks and nothing is waiting. `stalledProxyScript()` gains `waiting()`, the asks whose connection is
  still open. The spec keeps Chromium's net log (`--log-net-log`) with a failed test's output, about 90 KB.
- **No CHANGELOG line:** users see no change.
- **Proof:** the old check failed in soak run 50817934766. The narrowed one passed 60 launches of each proxy spec on
  macOS in soak runs 50823492810 and 50828220323, and E2E (macOS) in CI run 50828169315. It still catches BUG-40: a
  throwaway spec that put the window's session on the stalled script failed it (run 50832622689, never merged).

### Review fixes (PR #165)

- `update-startup-proxy.spec.ts` polled `proxy.asked` for the script. A session that went direct may put it there as it
  is made, so an update check that stopped keeping the system's settings (BUG-58) could still pass. It now polls
  `proxy.waiting()`: only the update check's ask stays open.
- `startup-proxy.spec.ts` caps the startup asks at what the net log shows: at most two (the window's session and the
  default one), all for the script.
- The sensitivity run (50832622689) proved the check after startup only. A window session that waits on the script at
  startup is caught by the chat list not showing in time. ADR 0073 says so, and ADR 0046 points to it.

## 2026-12-20 — BUG-29: the Workflow page's checks load once, and wait for GitHub only so long (developer)

- **Cause:** the Checks, Pull requests and UAT sections each called `checks.load` on their own (three calls for one
  answer), and the server's answer waited on GitHub detection (`git remote -v`, then `gh repo view`, `gh --version`
  and `gh auth status`) with no limit on the whole. Each `gh` call has 15 s, two in a row up to 30 s, and on Windows
  `cmd.exe` can be ended while `gh` holds its output open. A `gh` stuck on sign-in or the network left every section on
  "Loading…" with nothing said.
- **Fix, server:** `check-settings.ts` starts GitHub detection with the load, alongside the scan, and waits for it
  only as long as one `gh` call may take (`GH_TIMEOUT_MS`, one constant in `gh-run.ts` now, used by `runGh` and
  `repoIsPublic` too). Past that, or when detection fails, where checks run falls back to this computer and both its
  reason and the Pull requests line say "Couldn't check GitHub. Open this page again to retry."
  (`GITHUB_COPY.unchecked`); the rest of the view loads as usual. Detection goes on and stays cached for its minute, so
  the next visit shows its answer. The limit follows `ghTimeoutMs`, so tests that give a fake `gh` no limit (BUG-28)
  keep waiting as long as it takes; the timer is the server's `Timers`.
- **Fix, client:** the checks bridge shares one `checks.load` per folder while it runs (`sharedLoad`), so the page's
  sections wait on one answer.
- **No split answer:** a fast config part before GitHub would need a second call or a streamed answer, for a wait
  that is now bounded and runs alongside the scan. ADR 0072 (0071 is taken by an open branch).
- **Fail-first:** server `check-settings-bound.test.ts` (real repository, scanner and settings; a `gh` that never
  answers until the test lets it go; the clock moved by hand): before, "Error: Test timed out in 20000ms" (the load
  never answered). Client `workflow-loading.test.tsx` (real App, page, sections and `serverChecks`; only the socket
  faked): before, "expected [ { dir: '/home/me/manager' }, …(2) ] to deeply equal [ { dir: '/home/me/manager' } ]"
  (three loads). Its failed-load test passed before too: a load that fails already showed its error in each section.
  After: all pass.
- **E2E:** `auto-merge-story.spec.ts` checks the Pull requests section has loaded and no "Loading…" is left on the
  Workflow page, and takes `bug-29-settings-workflow-loaded`.
- **CHANGELOG:** Fixed, the Workflow page no longer stays on Loading.

### Review of PR #164 (developer)

- A save after a hung detection waited the 15 s limit again: `set` ends with a load, and the cached detection was
  still unsettled. A detection that passed the limit is now marked late; until it answers, loads and saves answer at
  once as unchecked. Regression: `check-settings-bound.test.ts` "a save, and the loads after it, answer at once";
  before the fix, "Error: Test timed out in 20000ms."
- With nothing chosen and GitHub unchecked, the page showed "On this computer" as chosen, while the checks still waited
  on detection and could run on CI, and the chosen segment couldn't be clicked to pin it. `ChecksView.where` is now
  null then: no segment is chosen and either can be picked. Before the fix: server "expected { Object (where, chosen,
  ...) } to match object { where: null, … }"; client "expected [ false, true ] to deeply equal [ false, false ]". A
  saved `ci` or `local` is kept on timeout (the `local` case timed out before the fix, waiting the limit again).
- `bounded` is exported and tested: a failing detection answers null at once and leaves no timer.

## 2026-12-21 — BUG-47, BUG-84: every e2e app close is timed, and a hung one says where it stuck (developer)

- **BUG-84, the harness's part.** Playwright's `ElectronApplication.close()` has no time limit: it asks the app to quit,
  then waits for its process to close. The harness's close copied `main.log` before the quit and dropped the app from
  `openApps` before closing it, so a close that never ended held the test to its timeout and the worker's teardown,
  with a log that couldn't show the quit (Ubuntu run 50848228594, macOS run 50863425835).
- **Timed, not hidden.** `e2e/app-close.ts`: after 15 s a close asks the app's main process what its event loop waits
  on, keeps its threads' stacks, lists its process group, ends the group (tree on Windows), and fails with that. The
  log is copied after the close. Playwright's own `close({ timeout })` was proposed upstream (microsoft/playwright#40586)
  and closed unbuilt, so the harness does it. 15 s is well over a normal close (under 1 s) and the server's 5 s stop.
  This cuts a hang off and says where it stuck; it doesn't fix the hang.
- **A gone app's pid isn't ended.** Once the app's own process has exited, its pid may be another process's: Windows
  then ends nothing, and macOS and Linux end the process group only while `ps` still lists processes in it (a group id
  in use isn't reused). The app stays in `openApps` until it has closed, so teardown joins a spec's close still hung
  when the test timed out, and fails with its message, even when the app has exited and Playwright's close waits on
  its output. An exited app whose close never started is skipped (BUG-47).
- **App side still open.** One hang caught with the timed close (soak 50870471645, macOS): the app was still running
  and never logged "Quitting". 2,559 macOS and 756 Ubuntu tests since, with the probe, had none. BUG-84 stays open for
  that cause; the next hang names it.
- **BUG-47** was fixed by BUG-55 (e1a70326); its regression test is added here and fails on the code before it.
- **No CHANGELOG line, no ADR:** test harness only; users see no change.

## 2026-12-21 — BUG-84: what the macOS hang of run 50947865068 shows, and what the next one will say (developer)

- **The hang.** CI run 50947865068 (attempt 1), E2E (macOS), `start-story.spec.ts:16`, test 94. Every step passed by
  4.2 s; "Close context" ran from 4.26 s to 34.51 s. `main.log` ends at "Server: Page connected" (01:55:26.584Z), with
  no "Quitting". Still in the group: the Electron main, its GPU, utility and renderer helpers, and a zombie, 9284.
- **Playwright asked the app to quit, then dropped its connection.** Playwright 1.64.1's Electron close evaluates
  `app.quit()` in the main process (any error swallowed), closes its inspector connection, then waits for the process
  to exit, with no limit. Electron's stderr, in the probe's error, has "Debugger ending on ws://…": Node prints that
  when the last inspector session leaves while the inspector still listens (`InspectorSocketServer::SessionTerminated`).
  So the harness's probe through Playwright ("Target page, context or browser has been closed", 3 ms) could never
  work in a hang of Playwright's close: by then Playwright has always dropped the connection.
- **No stacks: `sample` timed out.** The close ended 15.2 s after the probe, which is `sample`'s 15 s limit, and the
  harness swallowed the error, so no file and no reason.
- **What the group suggests (not proven).** The server is forked from main with the Electron binary as Node, so a
  running one is listed as "Electron" with no `--type`. None is, so it had exited. It exits when main closes its IPC
  channel, which main's `before-quit` does (`server.stop()`). The zombie is most likely that server: Node reaps its
  children on main's event loop. "Quitting" is queued in that same `before-quit`, but the log is written by the event
  loop too. Both point the same way: `before-quit` ran, and then main's event loop stopped running, with its window
  close, `will-quit` and `app.exit` never reached or never finished. That `app.quit()` itself returned (Playwright went
  on to close its connection) puts the stop after it. Not proven: the zombie's pid and parent weren't recorded, and
  9284 could be another child.
- **Not BUG-86.** BUG-86's log shows main's loop running ("Window hidden" after the close), and its teardown quit took
  0.2 s. Here the loop stopped after the quit began. BUG-86's fix is in `lifecycle.ts`, `ipc.ts` and the settings;
  this change touches only main's quit handlers, so the two don't share code paths.
- **What the next hang will say.** The app records each step of its quit from `before-quit` on, in memory, timed:
  the window's close and closed, `will-quit` (and a repeat of it), each flush the exit waits on, and `exit`
  (`src/quit-path.ts`; e2e reads it as `featraTest.quit`). It can't go in `main.log`, which needs the loop, and lines
  after "Quitting" would break its "last line" rule. The harness asks for it through the app's Node inspector on a
  connection of its own (port from `process.debugPort` at launch, `e2e/inspector-probe.ts`) once Playwright's is gone.
  Its HTTP side answers from the inspector's thread, but the question runs on the main thread, so "didn't answer within
  3 s" now means main isn't running JavaScript. The message also says why the stacks are missing ("sample didn't
  finish within 15 s", or what the tool said), and gives each process's state and parent from `ps`, so a zombie shows
  with its parent.
- **Fail-first:** `test/quit-path.test.ts` and `test/e2e-app-close-looks.test.ts` fail on origin/main: the modules and
  exports they test don't exist. The looks test asks a real Node inspector, its own process's. The existing close
  tests pass unchanged.
- **No CHANGELOG line, no ADR:** e2e diagnostics: the app keeps its quit steps in memory, read only in e2e runs;
  users see no change.
- **Soak, no hang:** full e2e suite x3, macOS 50960305086, 50960309065, 50960313766; Ubuntu 50960317408,
  50960321134; all passed. PR #173 CI 50960507273 green on all three OSes. BUG-84 stays open until a hang is caught
  with these diagnostics.
- **After review: the quit's start is noted first.** `before-quit` noted its start last, after the lifecycle, the
  server's stop, the stall watch and "Quitting", so a call there that threw or never returned left "not asked to quit".
  Main's quit handlers move to `src/quit-handlers.ts`: the start is noted first, then each call as it returns
  (`lifecycle`, `server stop asked`, `stalls stopped`, `logged`), so the last step noted names the call it stopped
  after (`test/quit-handlers.test.ts` failed on the old order). To check with the next `sample`: main has no
  `uncaughtException` handler, so a throw in a quit handler shows Electron's modal error box and holds the main thread,
  with no "Quitting" line, which would fit run 50947865068 (not shown). The stacks would show the dialog's run loop.
- **The inspector path, proved against Electron.** `failure-evidence.spec.ts` asks a running app through its own
  inspector, at `process.debugPort`, and gets "…; quit: not asked to quit": the port is the bound one under
  `--inspect=0`, the inspector listens, and `featraTest` is reached. The probe gives up after 3 s or when the harness
  does, closing its connection, and a `ps` that fails is named in the message like a stacks tool.

## 2026-12-21 — BUG-10: settings.spec waits for each settings file to be saved (developer)

- **Cause: the test, not the app.** Playwright's `expect.poll` stops at the first error its callback throws; it only
  tries again on a value that doesn't match. Checked against the installed Playwright 1.64.1: a callback that throws
  twice, then answers, failed after 1 call in 8 ms. The CI failures match: run 42628722166 gave up 765 ms into the
  test on ENOENT, and run 44843791866 gave up 7 ms into the poll. On a fresh profile `settings.json` doesn't exist
  until the first save. Settings shows a change at once and saves it after (`useSaves`, BUG-32), so the page showed
  Dark before the file existed, and the throwing read ended the poll. The 60 s timeout on Windows (run 42630439092)
  was the same failure: the `finally` then deleted the profile while the app still ran (9873594d).
- **The app saves promptly and confirms it.** `saveApp` writes at once (JsonStore: serialised, temp file and rename,
  no debounce) and the page shows what the save answered, reverting a failed one (BUG-32). Nothing in the product is
  late, so there is no product change and no CHANGELOG line.
- **Fix:** `readSettings` moves to `e2e/settings-file.ts`, where a unit test can reach it. It reads a missing file as
  no settings (since 9873594d, untested until now), so the poll keeps waiting for the save, and any other error still
  throws. The project-override test's
  read after Reset (`settings.spec.ts`) was a plain `expect` on `config.yaml` right after the page showed Stories, the
  same race as its first read (run 42653229072, fixed in 987c941e). It now polls the file for the same text. Every
  assertion is unchanged.
- **Fail-first:** `apps/desktop/test/e2e-settings-file.test.ts` polls with Playwright's own `expect.poll` while the
  app's own `createSettingsStore` makes a fresh profile's first save. Only the timing is arranged: the save starts
  after the poll's first read. With the old read (`JSON.parse(await readFile(...))`), both tests failed with
  "Error: ENOENT: no such file or directory, open '…\settings.json'", as on CI. With the fix, both pass.
- **Proof:** soak of `settings.spec.ts` at 83dda7c6, no retries: Ubuntu run 50863500528, 30 runs, 180 of 180 passed;
  Windows run 50863506282, 20 runs, 120 of 120 passed.

## 2026-12-21 — BUG-52: the evidence scan-count test counts from a settled watch (developer)

- **Cause:** a test setup race, not a product bug. A new Work watch looks once more, a settle time (50 ms) after its
  first scan starts its watchers, so an edit made before they started isn't missed (BUG-12). The test took its count
  as the watch answered, then read four files and opened one. When those took longer than 50 ms, as under a loaded
  gate, that look landed inside the count: "expected 2 to be 1". A probe with every file event dropped before the
  watch heard it still ran the second scan exactly 50 ms after the answer, so no file event starts it. The only events
  the watchers saw were for `.git/featra`, which no target counts.
- **Fix:** the test's setup waits for that look to run before it counts: the counted scanner notes the watch's second
  scan, and `watches.shown` waits for it to finish. The product is unchanged: the look is needed, and dropping it would
  reopen BUG-12. The test's assertions and waits are unchanged; its setup moved into `countedWatch`, shared with the
  regression test.
- **Fail-first:** `evidence-files.test.ts` "scans nothing for a read however long it takes, on a busy machine too
  (BUG-52)" holds the read back three settle times, as a loaded machine does. Before the fix, "expected 2 to be 1",
  every run. After: it passes.
- No ADR and no CHANGELOG line: nothing a user sees changed.
- **Proof:** 20 full gates would take about 10 hours here (the server suite alone took 28 minutes), so the file ran 20
  times in a row while the full server suite ran alongside with the gate's 3 workers: 20 of 20 passed, both tests each
  time. One full server-suite run with 3 workers also passed.

## 2026-12-21 — BUG-37: the merge request test waits for the merge's notice (developer)

- **Cause:** a test wait, not a product bug. `request_merge` answers once the user is asked, and the merge the user
  allows runs after it; how it ended reaches the Dev Lead as a notice when the merge's last step is done. The test's
  `notices(n)` gave up after 200 polls of 25 ms, about 5 s, and returned what it had. The merge runs real git (about
  ten commands, plus scans), and on a loaded gate a git start can stall for many seconds (BUG-28), so the merge
  outlasted the poll and the test read no notice: "expected [] to deeply equal". A probe that added 1 s to each of
  the merge's git calls failed the same way after 6.3 s, with 7 of the merge's git calls run and no notice yet.
- **Why teardown hung:** the failed test left the merge running, and the world's teardown (closing the scanner, which
  waits for scans in flight, then removing the repository) raced the merge's git and scans. The probe's teardown took
  about 2.6 s, so the 120 s seen in STORY-66's loaded gates wasn't reproduced; there each git start the teardown and
  the merge waited on could stall. The fix removes the race rather than the delay.
- **Not seen on CI:** the failed-job logs of the last 132 failed CI runs never show this test failing; its file passes
  in 1.3 to 2.5 s there. It failed only in local full gates under load.
- **Not the BUG-49 pattern as such,** though close to it: nothing is read before a view loads. It is the fixed-wait
  pattern of BUG-35 and BUG-39, fixed the same way, with no deadline of its own (BUG-28).
- **Fix:** the merge world's `noticed(n)` answers when the fake chat manager is told the `n`th notice, whatever the
  time, and is named at the hang guard if it never is. The world counts the merges the user allowed through
  `request_merge`, and each test's teardown waits for them to end before the repository goes. The "chat ends" test's
  retry loop, also a fixed 5 s, now uses `until` on the ask being taken. Every assertion is unchanged. The product is
  unchanged, so there is no CHANGELOG line and no ADR.
- **Fail-first:** `merge-request-slow.test.ts` holds the merge's git back. One test moves the clock on a minute
  meanwhile; with the old poll, `noticed(1)` gave "expected [] to deeply equal" the merged notice. The other waits for
  the teardown's `merging()`; with a teardown that didn't wait, the story's branch was still there. Both pass now.
- **Proof:** 50 full `pnpm test:unit` runs would take about 19 hours here, so `merge-request.test.ts` and
  `merge-request-slow.test.ts` ran 50 times in a row (`pnpm exec vitest run` in `packages/server`) while the rest of
  the server suite ran over and over alongside with a worker per core (CPU 99% on average): 50 of 50 passed, every
  test each time, each run taking 19 to 48 s against 18 s alone. The four load runs of the server suite passed too.
- **Review fixes:** `merge-request-teardown.test.ts` proves the teardown's wait. It leaves a held merge running as its
  test ends, then checks after the world's teardown that it ended merged. Without `await m.merging()` it failed 5 of
  5 runs: git couldn't start in the removed folder and the merge ended "not merged". The 120 s hang was never
  reproduced; the fix removes the race believed to cause it. A merge that never ends is named at the hang guard as
  "the allowed merges to end". The Dev Lead not seeing a merge under way after allowing it went to the roadmap.

## 2026-12-21 — BUG-49: tests find the Work list once its cards are in (developer)

- **Cause:** a test race, not a product bug. The Work list region shows "Loading…" until the server's first list
  comes, and its rows come with that list in one render; nothing changes after. About 50 client test files found the
  region with `findByRole`, which passes on the loading region at once, then looked up rows with `getByRole`, which
  doesn't wait. The harness's fake server answered in a microtask, so the list nearly always won; the real server
  answers over a socket, a task later. Under a loaded gate the lookup ran first: "Unable to find an accessible element
  with the role "button" and name "Delegation"" (run 46174728281, `send-annotations.test.tsx`; BUG-8 was the same in
  `work-list.test.tsx`). A scan of the failed CI runs since then found no other hit.
- **Fix:** the region is `aria-busy` while its cards load, as `Page` already is while it loads. Tests find it with the
  shared `findWorkList()` (`harness-queries.ts`), which waits for it not busy, so every row and control the list shows
  is there. Every `findByRole("region", { name: "Work list" })` in the client tests now uses it; their assertions are
  unchanged. The fake server answers the first list a task later, as the real one does, so a lookup that doesn't wait
  fails every run instead of under load.
- **Fail-first:** with the fake answering a task later and the tests unchanged, 244 tests in 36 files failed, every one
  a lookup of the list's content before the list came ("Delegation", "Cards and the feature list", "Review draft
  FEAT-2", "Layout", "New bug" and others). `work-list-loading.test.tsx` failed both tests without the product's
  `aria-busy`: no busy region, and the server's alert not there yet. After the fix: every client test passes, three runs
  in a row.
- Only the Work list fake answers a task later for now. The card, chat, inbox, needs, review and roles fakes still
  answer their first update in a microtask, and the card pane has no `aria-busy`: that is BUG-85.
- BUG-8 is the same race, in `work-list.test.tsx` AC1 on "Cards and the feature list": the same fix covers it.
- No ADR: `aria-busy` while loading follows `Page`. No CHANGELOG line: nothing a user sees changed. No e2e change:
  Playwright's locators wait, so no soak.

## 2026-12-21 — BUG-86: a close while the Close button is being saved follows the new choice (developer)

- **Cause:** main applies a Close button change only once `settings.json` is saved (BUG-32: a failed save applies
  nothing), so a close that came while the save was running read the old choice. In soak run 50884990369
  (`settings.spec.ts` AC6, macOS) the test checked Quit and closed the window 4 ms later: on macOS `trayExists` is
  always false, so the poll before the close didn't wait. By the test trace mapped onto `main.log`, `closeFromOs` ran
  at about 19:58:10.717, while the save was still running: the close handler, still set to keep running, hid the
  window. "Close button: quit" was logged at 10.719, when the save landed, and "Window hidden" at 10.728, since macOS
  reports a hide a few ms after `hide()` (the earlier close in the same test: about 20 ms). So the window was hidden by
  the stale choice, and nothing was stuck in a quit. In the same test the two earlier changes applied about 5 ms before
  `check()` returned; this one landed during the close.
- **Product:** a user can hit it too: a save that takes longer (a busy disk, or on Windows a file another program holds,
  which the store retries) leaves a close that follows the old choice. **Fix:** the settings IPC (now its own module,
  `settings-ipc.ts`) tells the lifecycle a save is running (`holdCloseUntil`); a close before it settles is held, then
  tried again, so it follows what the save left: the choice just picked, or the one still stored if the save failed.
  A quit (Cmd+Q, Exit) is never held.
- **Test:** the spec now also waits for `settings.json` to say Quit before closing, as it already did for the tray
  choice. `check()` returns before the page's save reaches main, while `closeFromOs` goes to main directly; the file
  says Quit only once main has the save, and main holds a close from when the save starts. Its assertions and
  existing waits are unchanged.
- **Fail-first:** `close-while-saving.test.ts` holds the store's rename and closes during the save: before the fix,
  5 of 6 failed (Quit then close hid the window on darwin, win32 and linux; keep running then close closed it; a failed
  save didn't follow the stored choice). After: all pass.
- No ADR: it keeps BUG-32's apply-after-save and only makes a close wait for it.

## 2026-12-22 — BUG-11 and BUG-27: the e2e harness's Windows helpers say why they didn't answer, and are stopped (developer)

- **Cause, as far as the logs show:** both are a PowerShell helper of the e2e harness (`user32-helper.ps1`,
  `busy-user.ps1`) not answering in 15 s while the Windows runner as a whole was stalled. Both start a cold Windows
  PowerShell 5.1, compile C# with `Add-Type` (csc.exe, a child process) and, for busy-user, load Windows Forms; that
  takes 0.6 to 1 s on a quiet PC. A scan of the Windows E2E logs of every failed or rerun CI and Soak run found four
  hits and nothing else: BUG-11's run 42648027018 (the user32 helper's "ready", in global setup) and the busy-user
  window in runs 43932200612, 45630801411 and 49361499121. In each busy-user failure the tests around it ran slow
  too, against the same tests in the rerun that passed: in 49361499121 six tests in a row took 2 to 23 times as long
  (19.1 s against 1.4 s, 32.1 s against 1.8 s), with a slow app start in the failed test's main.log; in 45630801411
  the two tray tests before it took 21.7 s and 28.8 s against 1.3 s and 1.7 s; in 43932200612 the tests either side
  were 2 to 7 times slower. In 40 passing Windows runs the busy-user tray test takes 1.3 to 3.4 s, with outliers of
  5.5 s and 12.9 s on runs where its neighbours were slow too. BUG-11's helper was still not ready about 27 s after
  it started (teardown still listed it). What stalls the runner, and which helper step it holds up, the logs can't
  say: the helpers wrote nothing to stderr and the harness kept nothing of them.
- **Fix:** the helpers name their steps. `helper-steps.ps1`, dot-sourced by both, writes "<ms since PowerShell
  started> ms: <step>" to stderr before and after `Add-Type`, the window's load and show, and the answer.
  `helper-process.ts` watches a helper: it keeps its stderr and exit state, logs a helper that answers after more
  than 5 s with its steps, and on a timeout lists the helper's child processes (a csc.exe still compiling shows
  there) and the busiest processes on the PC, then stops the helper with its children (`taskkill /T`). The failure
  then reads, for example, `The user32 helper didn't answer "ready" in 15000 ms: the user32 helper (pid 2868) was
  still running after 15000 ms. Its stderr: ...`. A helper that exits before answering says its exit code and
  stderr. A user32 helper that failed to start is dropped, so the next call starts a new one, and it no longer
  shows up again as a teardown leak (BUG-11's second criterion).
- **The 15 s waits are unchanged.** The CI timings don't show that a cold start needs longer: it needs about 1 s
  quiet, and the stalls that broke it lasted minutes (about 2.5 minutes in 49361499121), so a longer wait would
  mostly move the failure. If the new failures show `Add-Type`'s csc.exe as the slow step, the helpers could call
  user32 without compiling (P/Invoke through Reflection.Emit); that isn't done without the evidence.
- **Fail-first:** `e2e-helper-start.test.ts` runs the real `foreground.ts` with only the processes, clock and OS
  faked. Against the old harness all six tests failed: the timeout said only `The user32 helper didn't answer
  "ready" in 15000 ms`, with no state, stderr or stop; the next call reused the dead helper ("expected [ …(1) ] to
  have a length of 2 but got 1"); a slow answer wasn't logged; and the busy-user cases gave the bare 15 s message
  and an exit code without stderr. `e2e-helper-steps.test.ts` runs the real `user32-helper.ps1` on Windows; against
  the old script its stderr was empty ("expected [ '' ] to deeply equal [ StringMatching{…}, …(3) ]"). Both pass now.
- No ADR: a test-harness diagnostic. No CHANGELOG line: nothing a user sees changed.
- **Review fixes:** a busy-user line that came while the timed-out window was being reported resolved the wait, so
  the failure was lost and the window was then killed under the running test: the line is now ignored once it is
  late. A helper that ended while its processes were listed (up to 10 s) was still `taskkill /T`ed by its pid, which
  Windows may have reused: the end is checked again first. A ready that came after the timeout was logged as
  answered, and a listing that timed out gave the whole command line; both fixed. With the code before these fixes,
  the four new tests in `e2e-helper-start.test.ts` failed: 'pending' instead of the busy-user failure; "was still
  running" and a taskkill for a helper that had exited; an "answered after 15000 ms" log; and "Command failed:
  powershell.exe ...". A new case covers that a timeout on any command, not only ready, stops the helper and the next
  call starts another. The PowerShell arguments are one constant, `POWERSHELL_FILE`. Under WSLg the start-failure
  stop isn't covered (`child.kill()` ends only the interop stand-in), and busy-user.ps1's steps have no unit test.

## 2026-12-22 — BUG-50, BUG-45, BUG-51: Windows stalls as the app starts, cause not proved (developer)

- **Evidence gone.** The three failures (runs 46426081400, 45968240720 and 46825915647, Nov 27 to Dec 2) kept no
  artifacts: CI keeps traces 14 days, only on failure, and each launch's logs 3 days. Since Dec 6 none of their shapes
  has failed again: every failed Windows job in CI since then was read, and the failures there are other bugs' shapes.
- **Two shapes, not one.** BUG-45's setup, BUG-51's first Dev Lead chat and BUG-50's `proof-preview.spec.ts` attempt
  are answers held for over 5 s right after a launch. That matches what BUG-46 (Dec 3) and BUG-56 (Dec 6) found and
  fixed: SQLite journal files a scanner held, about 2 s per write, on the server's event loop. BUG-50's
  `inbox.spec.ts:50` attempt doesn't fit it: the page had been trading frames, then nothing came for about 15 s
  mid-test (from 08.769 to 23.9), while the server owed an `inbox.list` at about 11.65. No start-up pause explains
  that, and it came before the server logged its stalls (BUG-46), so what held it is not known. It is left open, under
  no explanation.
- **What is left at start-up looks like the runner, not the server.** The launch logs CI keeps for passing tests too
  (55 runs, Dec 21 to 22, 7,465 Windows launches) have 87 "The server was blocked" lines, 46 of 1 s or more, 12 of 2 s
  or more (up to 4.3 s). All 46 began within 5 s of the launch, 28 before the page connected. In 38 of them Electron's
  main process, in the same launch, logged "The app was blocked" too; in 31 within 1 s of it, 27 of those within 30% of
  its length (server 4339 ms and app 4151 ms, 4004 and 4096, 2042 and 1852). One process's own work can't block
  another's event loop for the same time, so the pause is most likely the machine's (CPU, disk or the scanner at
  start-up), not work in the server. In 8 of those 55 runs, Ubuntu (1,137 launches) logged no stall at all and macOS
  (1,089) none in the server; Windows (1,129) logged 17 in the server. A 1 to 5 s pause in the first seconds of a
  launch can still eat into a test's 5 s wait for the first answers. This is not proved for the three failures.
- **Change: the stall line says how much the process ran.** `watchStalls` takes a `measure` (`processMeasure`: the
  process's CPU time and the wall clock) and adds them: "The server was blocked for 1200 ms (CPU 12 ms of it, from
  10:00:00.250 UTC)". Both cover the late check's window: from the last on-time check to the late one, the stall plus
  one 250 ms tick. CPU about the window's length means the process's own work held it; CPU near none means it waited
  or wasn't scheduled. The CPU counts every thread of the process (libuv's pool, the garbage collector, Electron's
  other main-process threads), so it can exceed the window. The window's start is in UTC, so the app's and the
  server's stalls line up although the app stamps the server's lines when they reach it. Both the server and main pass
  `processMeasure`.
- **Change: soak runs keep each launch's log** (`FEATRA_E2E_LOG_DIR`, artifact `soak-<platform>-logs`, 30 days), as CI
  does, so a soak's stall lines can be read without a throwaway change.
- **Fail-first:** against main's `slow-log.ts`, "Tests 2 failed | 7 passed (9)": `slow-log.test.ts > says the CPU used
  in the late check's window`: "AssertionError: expected "vi.fn()" to be called once with arguments", and `measures
  the process's own CPU time` (no `processMeasure`). Against main's `soak.yml`, `soak-plan.test.ts > keeps each e2e
  launch's log` failed: no `FEATRA_E2E_LOG_DIR` in the soak job.
- **Not fixed:** nothing in Featra is shown to cause either shape, and no product change is made, so no CHANGELOG
  line. The cards stay open until a failure is read with the new line. No ADR: logging only.
- **Proof:** soak 51116675721 (69aab63a, before main was merged in), the four specs on Windows x20, 140 passed. Its
  logs already show a server stall the server barely ran through: "blocked for 1585 ms (CPU 16 ms of it)", with the
  app blocked 1129 ms at the same time. Soak 51127458841 on acd2fb99, after the merge: 140 passed. In it both
  processes stall over the same windows on almost no CPU: the server 1999 ms (CPU 63 ms) and the app 1543 ms (CPU 0 ms)
  from 17:57:12.

## 2026-12-22 — BUG-38: a spec's folders wait for its app to close (developer)

- **Cause:** a harness bug, not a product bug. Specs close their app at the end of `try` and remove the profile in
  `finally`. After a failed step, `finally` ran while the app was still open, before the evidence fixture closes it.
  On Windows the app holds files in its profile, so `rm`'s retries (`maxRetries: 20`, retried again for each parent
  folder) waited until the 60 s test timeout. The step's error never left `finally`, so Playwright reported only
  "Test timeout of 60000ms exceeded". Run 44843791866: `settings.spec.ts:84` failed in 0.0 s on an ENOENT (the
  stuck-step reporter's line), the test ended at 1.0 m, and it kept `electron-54-window-1.png` and `electron-54.zip`
  but no `electron-54-logs`: the log had gone with the profile before the fixture copied it. On macOS and Linux the
  removal succeeds at once, so the log was lost there too.
- **Fix:** one shared `temp-dirs.ts` makes every temporary folder (`tempUserData`, `tempProject`, `tempDir`). Its
  `dispose` removes the folder at once when no app the test launched is open; otherwise the folder waits, and the
  evidence fixture removes it after it has closed the apps and kept their logs, even when a close hung and the app
  was ended. The four spec-local copies of the `rm` disposer and `draft-project.ts`'s use it too. No spec changed
  how it closes or disposes.
- **Fail-first:** `test/e2e-temp-dirs.test.ts` runs the real `temp-dirs.ts`, `evidence.ts` and fixture teardown, with
  Playwright's app and Windows' file lock faked. With `dispose` removing at once, as before, the failed spec rejected
  with "EBUSY: resource busy or locked" instead of its ENOENT, and with no lock (macOS, Linux) no
  `electron-<n>-logs/main.log` was kept. Both pass with the fix. End to end, `evidence-run.spec.ts` runs a stuck test
  (`stuck-app/failed-step.stuck.ts`) that fails a step and removes its profile in `finally` with the real app open,
  and checks that the step's error is reported, not a timeout, and the log is kept. It was committed before the fix,
  to fail on CI first (the soak runs are on the card).
- `tempDir` keeps no return type: the BUG-71 locator check finds temp folder prefixes through a helper only when its
  signature has no braces.
- **Review round 2:** teardown reports several failures in one error whose message lists each (`throwAll` in
  `evidence.ts`), since Playwright shows an error's message and stack, not an `AggregateError`'s `errors`. This also
  applies to `closeLeftRunning`'s "Apps the test left running didn't close". Unit cases, with the clock faked, prove
  that a hung app is ended and its folders are still removed, and that both messages appear when two things fail.
  `review-feature.spec.ts` now removes its worktree through `removeWhenAppsClosed`. `tempDir` is imported only from
  `temp-dirs.ts`. `app.ts` still exports `tempUserData` and `tempProject`, because the specs that use them import
  `launch` from there. `uat-journey.ts`'s `commitOnBranch` keeps its own removal: it runs in the middle of a test,
  `git worktree remove` has already deleted the worktree, and the app never opens it.
- No ADR: a test-harness detail. No CHANGELOG line: nothing a user sees changed. The e2e change is proved on CI.

## 2026-12-22 — BUG-85: every fake's first update comes a task later, and tests find loaded views (developer)

- **Cause:** a test race, as in BUG-49. The card, chat, inbox, needs, review and roles fakes answered a watch in a
  microtask; the real server answers over a socket, a task later. Tests found a pane, then looked inside it with
  `getBy`, which doesn't wait.
- **Fakes:** one helper, `firstUpdate` (`packages/client/test/first-update.ts`), sends the first update a task after the
  watch starts, and nothing once the watch is stopped. The Work list's fake uses it too.
- **Loaded state:** the card pane, a feature's review and a chat are `aria-busy` until their first update; nothing
  visible changes. Tests find them with `findCard`, `findReview` and `findChat`, which wait for not busy, as
  `findWorkList` does. Assertions are unchanged.
- **Fail-first:** with only the fakes changed, 2 of 1,449 client tests failed, both in `chat-mode.test.tsx`. Testing
  Library waits out a task after each click and find, so one task's delay hides the other early lookups.
  `view-loading.test.tsx` fails its three loading tests without `aria-busy`, and `first-update.test.ts` fails if the
  first update goes back to a microtask.
- **Not proved:** that every existing test now waits. The other early lookups were found by search and reading, not by a
  failing run, so at Accept the user reworded that criterion to say so. A new test that finds a view with a plain `findByRole` can still look too
  early and pass: use the shared finders.
- **Review of PR #178:** a chat isn't busy while it shows why an action failed: a busy section's alert may not be
  announced. Tests that say a button the Work list brings isn't there first wait for the list, by the sidebar's UAT
  entry (`findUatEntry`), which the same watch brings.
- No ADR: it extends BUG-49's pattern. No CHANGELOG line: users see no change.

## 2026-12-22 — BUG-87: a test's side worktree is removed even when held for a moment (developer)

- **Cause:** Windows won't delete a folder that is a running process's working folder, and `git worktree remove`
  doesn't wait: it fails with "Permission denied" after deleting what it could and dropping the registration. Which
  process held it in run 51191241473 couldn't be named. The app's own `git commit` there can cause the same refusal
  (3 of 360 local removals), but in that run it had not started. The card has the evidence.
- **The app's commit is legitimate:** it must commit a feature's record where its branch is checked out (ADR 0063), and
  holds the folder only while that git runs, about 0.2 s.
- **The product has the same removal bug:** `removeFolder` in `merge-git.ts` runs git's removal again after a refusal,
  as if git had changed nothing. The story's folder and branch then stay. Filed as BUG-90, not fixed here.
- **Fix:** `e2e/side-worktree.ts`. `removeWorktree` runs git once, then removes what a refused removal left, in one try
  at once and 20 more 100 ms apart (a number of tries, not a deadline); one that stays refused fails with git's reason.
  It doesn't run git's removal again, since git then says only "is not a working tree". A removal git refuses before
  deleting anything (the folder is still a worktree) isn't tried again. Each rescue writes a line to the run's output,
  so holds stay visible.
- **Teardown:** `disposeWorktree` waits for an app a failed step left open, as BUG-38 does for other folders. A removal
  that stays refused is reported by the fixture's teardown, so it doesn't replace the step's error or skip later
  removals. `feature-burn-up.spec.ts` used to ignore a refusal; it now fails the test.
- **Fail-first:** `test/e2e-side-worktree.test.ts` uses real git and, on Windows, a real process in the folder;
  elsewhere a read-only parent folder gives git's same message. On the old direct call 3 of the first 5 failed;
  the 2 added in review failed on the first version of the helper. Those that need a hold are skipped for root, which a
  read-only folder doesn't stop.
- No ADR: a test-harness detail. No CHANGELOG line: nothing a user sees changed.

## 2026-12-23 — BUG-90: a story's folder that is still in use is said, and its branches don't wait (user, developer)

- **Cause:** on Windows, `git worktree remove --force` of a folder in use deletes what it can, drops the worktree's
  registration and fails with "failed to delete". Featra ran it again, got "is not a working tree" and gave up. The
  folder and the branches stayed, the remote branch wasn't mentioned, and merging or abandoning again was refused.
- **The user chose (2026-12-23):** wait out a short hold, about 2 seconds, then say truthfully what's left. The branches
  go once git has let the worktree go, under the same checks as before. Featra names the folder; the user deletes it.
- **Rejected:** remembering the folder and deleting it when the project next opens; a Try again button; looking for a
  hold before starting.
- **One place:** `removeWorktree` (`worktree-remove.ts`) serves merge, abandon, a failed start and temporary checkouts.
  It deletes what git left only when git's own error says "failed to delete", and git no longer lists the folder as a
  worktree or lists it only because its registration was held too. It never follows a link or junction. After any other
  refusal, or when git can't say, everything stays.
- **Only what git left (PR #181 review):** git's removal ran again after "failed to delete", and the tries after it
  deleted whatever was in the folder. A worktree, repository or file someone put there in those seconds was lost. Git's
  removal is now never run again after those words. What git left is listed once, and only entries still as they were
  listed go, each looked at right before; anything new or changed, or another `.git`, stops it and everything stays.
  Two gaps of milliseconds stay, named in `leftovers.ts`. Tries are begun for 2 seconds from git's refusal, by the clock
  (they took 3.7 s when they were counted), and the one under way is finished: 30,000 files took about 9 s.
- **Hard links (re-review):** deleting one link of a file changes the ctime of its others, so in a pnpm tree Featra took
  its own deletions for someone's change and stopped. The ctime of a file listed with several links is no longer
  compared; one rewritten in place with its size and date put back then isn't noticed. With one link it still is.
- **Rejected:** closing the second gap by ctime too. Git changes that of a held read-only file, whose folder would then
  always stay.
- **Rejected:** moving the folder aside before deleting it, since Windows refuses to rename a folder in use.
- **No prune:** it would also drop the user's worktrees whose folder is only away. The one before each temporary checkout
  is filed as BUG-91.
- **Messages:** the folder is said to be in use only when Windows says so. When git refuses before deleting anything, the
  remote branch is now named too. A discarded card's pane stays open to say what's left, and Merge's notes stay in the
  card's pane when the merged card becomes read-only; both were lost before. No new component. An old merge refusal goes
  once the story is merged, not as soon as Merge is off: a conflict turns Merge off, and its message must stay. Opening
  another card while one is being discarded or merged still loses the notes: no existing surface could carry them.
- **Windows in CI:** the Gate runs on Ubuntu, so E2E (Windows) also runs the removal's tests with real holds.
- **Fail-first:** on the old code 19 of the 41 server tests in the 4 files failed, and both new client tests. One of the
  19 (git can't say whether it has the worktree) failed only because the old code never asks. The fake refusal in
  `story-merge-local.test.ts` now does what real git does, and its assertions are unchanged. For the review, 8 of the 9
  tests in `worktree-remove-kept.test.ts` and 5 client tests failed on the reviewed code; for the re-review, 3 more server
  tests and 1 client test.
- ADRs 0034, 0035 and 0071 are amended; no new one.

## 2026-12-22 — BUG-88: checks that couldn't be read are told from checks that haven't passed (developer)

- **Cause:** the app couldn't read GitHub, and said the feature's checks hadn't passed. In CI run 51213405617 a read
  that began after the checks were set to passed still ended in "Checks haven't passed on its latest commit yet", which
  the code reaches there only when `gh pr view` or `gh pr checks` gives no answer. Reads of about 15 s fit
  `GH_TIMEOUT_MS`. That the call timed out, which call it was, and why it stalled aren't proved: nothing was logged.
- **Told apart:** `FeatureChecks` has `unread`, shown as "Couldn't read its checks. Trying again." wherever the merge's
  reason shows. A story's Merge says "Couldn't read STORY-1's checks. Try again." Unread checks still never allow a
  merge.
- **The PR has its own wording:** when the PR itself can't be read, or comes without its head commit, the feature says
  "Couldn't read its PR. Trying again." (`pr-unread`) and the story "Couldn't read STORY-1's PR. Try again.", the words
  Abandon uses. With `checksWhere: local` the checks can have passed here, so naming them would be untrue. It is said
  the same way with checks on CI.
- **A click says "Try again.":** the merge after UAT is the only one Featra retries. A Merge to main or Approve that
  fails this way isn't, so it ends in "Try again." instead of "Trying again.", for the PR and for the checks.
  `GithubUnread` carries both wordings.
- **Read again:** the PR poller takes `unread` from its reader and reads again after 15 s, doubling each time, never
  later than the project's interval, so a GitHub outage isn't asked every 15 s. Only a feature's reads use it: they are
  what a merge after UAT waits on. The 15 s `gh` limit is unchanged.
- **No checks yet is an answer:** `gh pr checks` says "no checks reported on the '<branch>' branch" for a PR with none,
  even with `--required` (gh 2.96.0). Only that exact line counts as `none`, which never allows a merge; any other error
  is unread. The first version of this fix missed it, because the stand-in `gh` worded it differently.
- **When the merge's own read fails** it throws `GithubUnread`, so the feature is read again soon.
- **Logged:** `gh-run.ts` tells its caller's `log` why a command gave nothing usable ("timed out after 15000 ms",
  "exited 1"), by the command's fixed words only, never its arguments or what `gh` printed. It logs when that changes,
  and once when it answers again, not at every read. The feature's own line is kept by its reason too: when a PR that
  can't be read then comes without its head commit, it logs a second line, with the new reason. Finding out whether
  GitHub is usable passes no log: no `gh` there is normal.
- **Fail-first:** `feature-checks-unread.test.ts` failed 3 of 3 with the old message. For the review's fixes, each was
  undone on its own and a test failed each time.
- **Not here:** GitHub's sign-in that can't be confirmed still counts as signed out, so a feature or story can merge
  locally with its CI failing. Filed as BUG-92.
- **Not promised:** `uat-run.spec.ts` waits 30 s for the merge, so a `gh` that stalls several times in a row can still
  fail it. The screenshot and log will then say so.
- No ADR: it follows ADR 0072's "say it couldn't be checked" for one more read.

## 2026-12-23 — BUG-93: a story's folder stays while a repository in it has work of its own (developer)

- **Cause:** a merge looked for unsaved work with `git status`, which leaves out ignored folders, and then
  `git worktree remove --force` deleted the whole folder. A worktree or repository in `.claude/` went with it, unsaid.
- **Merge:** it still goes through. When a repository or worktree inside the folder has work that may exist nowhere
  else, nothing in the folder is deleted, its branches stay, and the note names each place and what is there.
- **Abandon:** the same places are listed in its warning and are part of the token the user confirms, so a change since
  asks again. What was confirmed goes; anything new found right before the removal keeps the folder.
- **One place:** `removeWorktree` looks right before git's removal, for every caller. Only a temporary checkout opts out:
  Featra makes it for itself, and test fixtures leave repositories in it. A start that is taken back is protected.
- **The rule (after the review of PR #182):** a repository goes only when its own records show that a remote has every
  commit in it (`received.ts`). Believed: `refs/remotes/`, what the clone wrote when it was made (its commit, and its tags
  while `packed-refs` is as old as it), and `FETCH_HEAD`'s lines from a configured remote. The remote must be on the network
  or in a folder that stays. The first version believed any ref a refspec names and any fetch, so a tag, a mirror or
  `git fetch . topic` hid commits made here.
- **SwiftPM keeps the folder:** its mirrors have the remote's commits as their own branches, and a commit pushed only to
  one looks the same, so no exception is safe. Clones and submodules, CMake's too, still go.
- **Also work:** a locked worktree; an unfinished rebase or merge, whose `--autostash` changes `git status` doesn't show; a
  file that is there but marked `assume-unchanged` or `skip-worktree`; commits and stashes of a nested worktree's
  submodules, which git keeps in the worktree's registration, outside the folder.
- **A repository's own folder is walked too,** since worktrees are kept in bare clones and in `.git`.
- **A limit of 10 seconds** for the whole look, which holds the card lane; git still running then is ended, and what is left
  couldn't be checked. Forty repositories take about 4 seconds.
- **Git starts in the home folder,** never in the repository: Windows looks for `git` there first, and a path of 260
  characters or more crashed the server. `runGit` also listens to its pipes' errors now, which was the crash itself.
- **The story's own files are looked at again** after the look inside, right before git's removal.
- **Merge and Accept refusals wrap** in the row by the same CSS rule as the note. Stop's is BUG-96.
- **Every folder is read,** `node_modules` too, since nothing says a repository there isn't someone's. Links and junctions
  aren't followed. 40,000 files in 8,000 folders took 0.5 to 0.7 s. Few folders and repositories are read at once, so the
  server isn't held up: asking 8 repositories at once stopped its event loop for 100 ms, and 2 at once for 30 ms.
- **Git in a repository Featra doesn't own** (`foreign-git.ts`): its config can name programs that `git status` runs.
  fsmonitor, hooks and every filter it names are turned off from the environment, which wins over its config; nothing
  is fetched and no lock is taken, so its index isn't rewritten. With filters off, a file they change (Git LFS) can count
  as changed when git has to read it again: the folder then stays though it needn't.
- **`--git-dir` is always given:** with a broken `.git`, git would look further up and answer for the story instead.
- **Rejected:** skipping `node_modules` by name; refusing the merge; deleting the rest of the folder around the work.
- **Gaps that stay:** work made between the look and git's deletion is lost. Ignored files aren't counted, nor commits only a
  reflog has. A remote is believed as last fetched, and so is a ref written by hand under `refs/remotes/`.
- **Fail-first:** on the old code 23 of the 36 new server tests failed, each because the work was deleted or not listed. The
  other 13 say what should still go. For the review, 20 of the 53 tests in `worktree-remove-nested.test.ts` failed on the
  reviewed code, one more there for the autostash, and tests for the late file, the long path, the time limit and a filter
  with no name.
- ADRs 0034 and 0035 are amended; no new one.

## 2026-12-24 — BUG-92: nothing merges on this computer when CI has the say (developer)

- **Three answers for GitHub:** usable, clearly not, or couldn't tell (ADR 0074). Only no GitHub remote, no `gh` file on
  the PATH, or `gh`'s own "not logged in" is a clear no. `gh auth status` prints the same "token is invalid" for a
  refused token and with no network, so that counts as couldn't tell.
- **One rule for every merge:** `mergeRoute` in work-format. A merge is made here only when the checks run here, there is
  no PR, and GitHub is clearly not usable. Only two places make a local merge, `story-merge.ts` and `feature-merge.ts`,
  and both ask it.
- **No choice of where checks run:** when only the repo's visibility decides and GitHub hasn't said, nothing merges. This
  stops merges here for a project with workflows and no signed-in `gh`; the message says to sign in or choose.
- **`checksWhere: local`, a GitHub remote, no PR:** kept as it was. Signed in, Merge asks for the PR. Clearly signed out,
  it merges here.
- **An unknown answer is kept for 5 s**, so BUG-88's reads after 15 s ask again. Auto-merge has the same retry, up to
  2 minutes apart, since nothing else would wake it.
- **Abandon and opening PRs:** both took couldn't-tell for local mode. Abandon now refuses, and a story moved into review
  gets its PR once GitHub answers.
- **Left as they are:** where a story's or bug's checks run while the repo's visibility is unknown still falls back to
  this computer. That evidence can't merge anything, since the merge asks again. Abandoning while clearly signed out
  still leaves the PR open.
- **Work row:** a refusal wraps there now. BUG-93 does the same for what a merge couldn't remove.
- **After the review of PR #183:**
  - `gh auth status` asks with `--active`, so another stored account can't fail it. Only "unknown flag" falls back.
  - The way out in the message is `gh auth login`, not `gh auth status`: it helps with a refused token, and with an
    Enterprise-only sign-in on an old `gh`, where `gh auth status` alone would look healthy. Newer `gh`'s `--json hosts`
    isn't used to tell a refused token apart; the message covers both.
  - A story whose PR is opening or owed makes a merge wait. Otherwise auto-merge records "has no PR" and never retries.
  - Only "usable" is kept for a minute; every other answer for 5 s.
  - Usable with no GitHub remote found counts as couldn't tell: the two answers are from different moments.
  - `story-prs.ts` gave up what it knows of GitHub (`story-prs-github.ts`) and which stories moved into review;
    `services.ts` its closing (`services-close.ts`).
  - A recorded "has no PR" lapses once the card has a PR (`notMergedOf`), so auto-merge, the card and the Work row agree.
    It is told by its words, as the record has no kind; every other refusal stands as before. Auto-merge also tries again
    when a PR appears at the same commits, which covers a PR recorded while a try was reading the card.
  - Create PR keeps only a usable answer, so a click that says "Try again." leaves the button there.
  - Fail-first: a stale second account read as unknown; auto-merge said "not merged" at 0, 5 and 14 s; a sign-in made 5 s
    earlier still read as signed out; Settings had "This computer" checked.
- **Fail-first:** on the old code 33 of the first 41 new server tests failed. The 8 for Merge to main and Approve first
  failed on their own setup, with the checks still running; once it let them settle, all 8 failed because the merge went
  through.

## 2026-12-25 — BUG-98: the rare work in a story's folder that BUG-93 still let go (developer)

- **The story's own rebase or merge that isn't finished** counts like a nested one: git can have put changed files aside in
  it (`--autostash`), where `git status` shows none. `nestedWork` looks for it last and names it "the story itself", so
  Merge keeps the folder, and Abandon lists it and asks again when it changed.
- **Such a story can still be merged,** as before: its commits are all on its branch, and what was put aside stays with the
  folder. A story in a rebase is refused as having "no folder of its own", since git lists that worktree on no branch.
  Refusing both by name would be a product choice; it isn't made here.
- **A repository with a worktree outside the folder stays,** bare or not: that worktree can't do without it. One whose
  folder is gone doesn't count, unless somebody locked it, which is how git is told that it is only away.
- **A changed URL was a gap in BUG-93:** settings say where a remote is now, not where its refs came from. The clone's log
  does, so when that source doesn't stay, no ref under `refs/remotes/` is believed; the last fetch still is, by the URL
  git wrote with it. A clone from the network, or of a folder that stays, goes as before.
- **Refs that two remotes write:** when one of them doesn't stay, what it can write isn't believed for the other. Remotes
  with git's own refspecs don't share any.
- **Every ordinary bare clone keeps its folder,** mirrors too: it keeps the remote's branches as its own and no log, so
  nothing says that they came from a remote. Only one set up to fetch into `refs/remotes/` can go.
- **`GIT_CONFIG`** made `git config --list` read another file, so a nested repository's filters weren't seen and ran. No git
  that Featra runs gets it now.
- **In the product's words:** a nested place says "unfinished merge or update" and "needed by 1 folder elsewhere". BUG-93
  said "unfinished rebase or merge", which the rule against git's words couldn't see, as it wasn't in a copy table.
- **The time limit covers the walk too:** a `.git` file can name a drive that doesn't answer. What was found by then is
  named, and the rest couldn't be checked.
- **Gaps that stay:** a repository that wasn't cloned (`git init`, then a remote) or keeps no log, whose URL was changed
  without a fetch since: nothing in it says where its refs came from. A repository elsewhere that borrows this one's
  commits (`git clone --shared` of it): git doesn't tell this one.
- **Fail-first:** with the old code the new tests failed: the story's own merge, both clones with a worktree outside, the
  changed URL and the broad refspec all gave `{dropped: true, note: null}`; Abandon's old token was accepted; the filter's
  settings went unread; and the walk that got no answer ran into the test's own limit. Then each guard was undone on its
  own, those of BUG-93 that no test needed too, and a test failed each time.
- ADR 0034 is amended; no new one.

## 2026-12-26 — BUG-98: Merge is refused while a story's folder isn't finished (the user)

- **The user decided:** while a story's folder has an unfinished rebase or merge, Merge is refused and says why. This
  replaces "Such a story can still be merged" in the entry above, where one kind merged and another was refused as having
  "no folder of its own".
- **What counts** (developer): a rebase of either kind, a merge, a cherry-pick, a revert and `git am`, also when all the
  files are committed or put aside. A bisect is refused as well, as "an unfinished search through its commits": its folder
  is at another commit than the story's. It puts nothing aside, so it doesn't keep a folder from being removed.
- **One check for every merge:** a click, the Dev Lead's `request_merge`, and auto-merge, locally and on GitHub.
  `request_merge` is refused before the user is asked. Accept doesn't merge a story itself.
- **A folder off its branch** is found by the branch git's own files name (`rebase-merge/head-name`, `BISECT_START`).
  Only Merge and Abandon look for it; the scan still reads the card where it did (ADR 0016). A rebase begun in a bisect
  names no branch, so the bisect's file is read then. A bisect begun off every branch names a commit, so that folder is
  still nobody's.
- **In doubt, Merge is refused:** "Couldn't check STORY-1's folder. Try again."
- **Auto-merge waits** (developer; corrected in review): it tries again on a timer, because cancelling a merge changes
  nothing that Featra watches. It isn't the story's own refusal, which would stand until another commit, so it isn't
  recorded on the card. The Dev Lead is told once for each reason and commit, and again after a restart. It wasn't at
  first, so a story that stopped on a merge with conflicts, which had been refused as uncommitted changes, told nobody.
- **Removal still keeps the folder** for a merge, cherry-pick or revert with no file changed. Little would be lost, but a
  removal only meets one that was begun while the merge ran, or before a PR was merged on GitHub outside Featra: somebody
  is at work there, and a folder too many costs less than their place in it.
- **From the review of the entry above:** a worktree elsewhere that can't be read, access denied say, was taken for gone,
  and now keeps the folder. Six guards had no test, two of them of what the user confirms in Abandon; they have now.
- **More gaps that stay:** a worktree elsewhere looks gone while its drive isn't there, or after it was moved by hand. A
  clone's log expires (90 days by default), and its refs are then believed again after a URL change.
- **Abandon in the middle of a rebase** treats the folder as any other: what would be lost is listed, the token covers
  it, and the folder goes after the user confirms. Commits there are on no branch, so they are read again right before
  the removal: a new one keeps the folder and the branches, and that is said.
- **A feature's checkout** isn't checked: merging a feature removes no folder, and git won't move a branch over changed
  files that are in the way.
- The check right before a removal stays, for work begun while a merge runs. ADR 0034 and 0035 are amended.

## 2026-12-26 — BUG-99: a card in a checkout is committed as Featra wrote it

- **Decision (ADR 0075):** `git commit -- <card>` is gone from Featra. It committed what was on disk: a deletion while the
  worktree was being removed, or another program's text. Featra builds the commit from its own text in a temporary index
  and moves the branch only from the commit it read. `commitFeature` and Approve share it.
- **Why not check the commit afterwards and undo it:** the branch would have the bad commit for a moment, and another
  commit or a push could come in between.
- **Agreed with the Dev Lead:**
  - The same card is one that parses to an equal card. A hook that only reformats it gets its version committed. Any other
    version a hook writes is left uncommitted, and the log says so.
  - A git older than 2.36 is refused only when a hook file it would have to run exists.
- **Found while building:**
  - A card the user staged as another version than its file has is refused: the index is the only place that version is.
  - The checkout can switch branches at any moment, so Featra reads HEAD again before and after the move. A checkout that
    left the branch has its index put back.
  - A merge can't begin between the index and the branch, because git refuses one while they differ.
  - A missing folder was reported as "Git isn't installed", as Node gives the same error for both.
- **After the review:**
  - Featra looks at HEAD and at the file again just before it writes. An edit made while it read the checkout was lost
    before.
  - Settings git can't read refuse the write, as signing or a hook could be skipped unsaid.
  - Not done: reading the tree into the temporary index together with the first reads (about 0.07 s). That git would read
    whatever commit HEAD has at that moment, not the one the commit is made on, and showing that they are the same takes
    another git.
- **Cost:** seven gits one after another instead of two, about 0.4 s more a save on Windows. Reads that
  don't depend on each other run together, and HEAD and the shared git folder are read as files.
- **Commits checked:** only these two committed from disk. Starting and spawning, bug filing, check evidence, the knowledge
  hand-in, accept and inbox, abandon, and merges make theirs from Featra's own text or from committed trees.

## 2026-12-26 — BUG-91, BUG-101: git's registrations of worktrees, read and forgotten with care (developer)

- **No prune before a temporary checkout (BUG-91).** `git worktree prune` forgets every worktree whose folder isn't there,
  the user's too, and what was staged in it. Featra now looks only at worktrees named as its own temporary ones, of all
  three kinds, and removes each whose folder is gone by itself, with its owner file. The names are in one place,
  `temp-checkout.ts`, as the sweep and this both need them.
- **Not by `git worktree list`'s "prunable":** an old git doesn't say it, and it says nothing that a look at the folder
  doesn't.
- **Rejected:** locking the user's worktrees, or `--expire`. The first changes what isn't Featra's, and the second still
  forgets one that has been away for longer.
- **Featra's look writes nothing (BUG-101).** `git status` brings a worktree's index up to date as it reads. Right before a
  removal that is a new file in the registration, and the removal keeps a folder with new files. `uncommitted()` now runs
  with `GIT_OPTIONAL_LOCKS=0`, for all who ask it, so it also never holds the user's index lock. `anySince` is unchanged.
- **Why it was rare:** the index was written at least 4 ms before the removal's start in each of 4,000 looks, but the
  system dates files up to 1.7 ms later than `Date.now()` says. That is too little by itself, so what made the gap in the
  failures seen isn't known; that the index was dated after the start is, and now it isn't written at all. The failure
  didn't come back by load alone: 660 runs of the old code, 10 or 30 at once, all passed, and so did 660 of the new. So
  the tests don't wait for the race. One compares the registration before the look and at the removal; the other stops
  the clock before the look, and there the old code kept the folder and the branch each time.
- **Nothing else writes there** between the look and the removal: the look inside the folder already ran without optional
  locks, and the rest reads. With the user's `core.fsmonitor` on, git makes folders there, and those don't count.
- **Fail-first:** the user's worktrees were "not a git repository" once their folders were back; the index was rewritten.
  That Featra's own are still forgotten passed before too; only their owner files stayed behind.

## 2026-12-26 — BUG-94, BUG-100: what Featra does by itself is said in the app

- **Decision (with the Dev Lead; ADR 0034 amended):** when a story's pull request is merged on GitHub, what Featra couldn't
  remove is an Inbox item with Dismiss. A notification would be gone, and a line on the card unread, once the story is
  merged. "The feature has commits that aren't pushed" and "couldn't take the card" stay in the log.
- **A merged story in the middle of a rebase waits, and the Inbox says for what.** Settling it at once was the other way.
  Git can hold the card, not committed, during a rebase, so that could lose the user's changes to it.
- **The item goes by itself** once nothing it says is still so. One that stayed after the folder was deleted would be
  untrue. No git runs for this while there is no item.
- **Auto-merge** tries a story that a rebase took off its branch as it last picked it, so the Dev Lead is told once what it
  waits for. Reasons that take turns at one commit are each told once; before, each turn was told again. What was told is
  forgotten when the story merges, is abandoned, gets a new commit or stops being ready.
- **Found while building:** `git rebase --autostash` puts the card's changes aside before it leaves the branch, so for a
  moment the card is as it was committed. A story with less history than it had counts as the same one.
- **Gaps accepted by the Dev Lead:** after a restart in the middle of a rebase nothing is said until it ends. An item stays
  until Dismiss if the folder's parent was deleted too, or if it names a branch on GitHub. What auto-merge itself leaves is
  only in the log when the story has no Dev Lead.

## 2026-12-26 — BUG-95, BUG-102: putting a stale copy back, and a worktree whose folder is missing

- **A stale copy is put back with a rename (ADR 0016 amended).** `git restore` deletes the file before it writes it. Git
  now writes the committed version in a temporary folder of the checkout, so its filters, line endings and file mode
  still count, and Featra renames it into place. The folder is at the top of the checkout, not beside the card, because
  of Windows' path limit.
- **The owner is written after git is ready**, so a git that is refused changes neither file. An edit the user makes
  meanwhile is kept, and they are asked to try again.
- **The card's index entry is put there anew.** `git restore --staged` keeps the entry's old size when nothing different is
  staged. With `core.autocrlf` the file put back is longer, so git took it for changed for good. Not `git add`, which
  could stage a newer edit.
- **A copy that can't be put back once its edit is applied is said so,** and it stays on screen until Dismiss, as the row
  goes: the owner has the same edit by then. A read-only card is made writable, as `git restore` replaced it too.
- **The temporary folder is in `info/exclude`,** not cleared later: clearing would need to know that no other put-back is
  using it.
- **A missing folder is named, with what to do:** bring it back, or, if it's gone for good, run `git worktree remove` for
  it. One message for Merge, starting a story, Accept, Abandon, Hold, saving a card, ending a feature, and the Inbox's
  knowledge. Featra never runs that command itself: the folder may only be on a drive that isn't there, and the command
  also drops what is staged or unfinished in that worktree.
- **Only a folder that isn't there is missing.** One that can't be read is still there, so the command is never suggested
  for it.
- **A merge that finds the folder missing waits**, as one in the middle of a rebase does. It isn't refused for good,
  because the folder can come back without a new commit.
- **A merge on GitHub isn't stopped by it.** The pull request merges, and the message says what is left on this computer.
  When it was merged outside Featra, the story isn't settled until the folder is back or forgotten, and an Inbox item
  says so.
- **Auto-merge** tries a story whose own folder went missing as it last picked it, as for a rebase, so the Dev Lead is
  told once.
- **What stays:** a card whose owner's folder is missing still leaves the Work list, so the user sees the message only
  from a view that was already open, or from a session. Showing such a card would be a change of its own.

## 2026-12-26 — BUG-97: stories' PRs while GitHub is out of reach (user decisions)

- **Abandoning a story whose PR Featra can't close, because GitHub is signed out: warn and allow.** The question links
  the PR and says it may stay open; the result says so again. It says "may", since git's own sign-in can still delete
  the branch on GitHub, which closes the PR. While Featra can't tell whether GitHub is usable, Abandon still refuses
  (BUG-92).
- **A story in review without its PR gets it by itself once GitHub answers, also one already in review when Featra
  starts.** This replaces STORY-11's rule that only a move into review after the start opens a PR. Only with "open story
  PRs" on. A story that is done, abandoned, on hold or merged gets none, nor does one whose PR was closed or merged on
  GitHub at the same commit: Create PR still opens one.
- **Checks held back (with the Dev Lead).** While Featra can't tell whether checks run in CI, a story's and a bug's wait
  instead of running here, and start once when GitHub answers or the user chooses a place. What is held isn't stored:
  after a restart Run checks starts it, as for any story already in review.
- **What git or GitHub refused, on a PR's note (with the Dev Lead).** The note gives the reason and the way out in plain
  words for the cases a user meets: sign-in, single sign-on, access, repository not found or archived, no connection,
  rate limit, a rule, a hook, a branch that moved on. Anything else is one general sentence. What the tool printed goes to
  the log only, its last 4,000 characters at most, without passwords and tokens. Git's messages are matched in English: in
  another language the general sentence shows.

## 2026-12-26 — BUG-104: a story's PR merged into another branch (user decision)

- **The card offers Create PR again, or the user abandons the story.** The click opens a PR into the feature, which takes
  the old one's place on the card. Abandon works with its usual warnings and never touches the branch the PR was merged
  into. Merge refuses, naming that branch, until the feature has the work. Featra never opens the second PR by itself.
- **What counts as having the work:** the feature's branch, here or on GitHub, has the PR's commit. A squashed merge into
  the other branch, brought into the feature later, doesn't count: Featra can't tell it from other work.
- **An accepted story** can get the new PR too, but Abandon still refuses a done one, as before.

## 2026-12-27 — BUG-113: a feature's PR into another branch (user decision)

- **While the PR is open, Featra refuses to merge it** and says to change its base back on GitHub.
- **Once it was merged into another branch, the card offers a new PR to main.** The feature stays not Done, and its card
  and the Inbox say where the PR went. The user's click on Create PR opens one into main, which replaces the old one.
  Featra never opens it by itself.
- **An Accept already given stays.** The feature becomes Done only when main has the work, also when it gets there some
  other way.

## 2026-12-27 — BUG-109: a branch the user deleted on GitHub

- **Featra never sends a feature's branch again by itself once it was on GitHub and is gone from there.** The card says so,
  and the user's click on Create PR sends it and opens the PR. A branch that was never on GitHub is still pushed for the
  feature's first story PR.
- **How it is told:** git's remote-tracking ref, the branch's upstream, or Featra's own note in git's config that it sent
  the branch (`branch.<name>.featraSent`). Featra leaves the upstream of a feature's branch and its base to the user.

## 2026-12-29 — BUG-133: a story merged on GitHub without passing checks

- **The user can mark it done anyway.** It is for a story that is accepted and merged but not Verified, because its checks
  failed or can't run any more, in CI or on this computer. The card says why and offers the button, and the user confirms
  once. No agent can do it, and Featra never does it by itself.
- **It stays honest.** The story becomes Done and its feature can finish, but it keeps showing Not verified. The history
  says who decided it and why it wasn't Verified. If CI passes for that commit later, it becomes Verified as usual.
- **Not offered while waiting is enough:** while checks still run, or while GitHub just hasn't been read, the story becomes
  Done by itself after CI's pass.

## 2026-12-28 — BUG-124: a merged feature that main reverted (user decision)

- **It stays open; the user can send it again or abandon it.** When main reverted a feature's merge before it was marked
  Done, its card says so, and the Dev Lead is told once. This also holds when Featra reads the PR before main is pulled. A
  feature that is already Done stays Done.
- **Send it again:** Create PR adds one commit to the feature's branch that brings the whole feature back beside what main
  got since, and opens a new PR. Only the user's click does that. The Accept stays, but nothing merges by itself any more:
  the user clicks Merge to main.
- **Abandon waits for the roadmap entry "Abandon a feature".** Featra has no Abandon for features, so the message names only
  Create PR.
- **What isn't certain is said as likely:** "main seems to have reverted this feature." A later change that takes out some
  of its lines is no revert and holds nothing up. When main is right as it is, the user clicks Create PR, the Dev Lead then takes
  the changes out on the feature's branch, and the user merges the PR.
- **Create PR never brings back less than the whole feature.** What was reverted is remembered outside the feature's branch,
  as the revert can get into the branch. When files conflict, Featra prepares the merge and the Dev Lead only resolves it.

## 2026-12-29 — BUG-140: Verified on a card that says "Not verified" (user decisions)

- **In review, Verified is empty while the PR's checks failed.** Until then a story with every criterion proven showed a
  tick at Verified, right above "Not verified: the PR's checks failed.", and lost it only once it was merged and accepted.
- **Then widened: Verified is empty whenever the card says "Not verified".** That covers checks that still run, checks not
  read from GitHub yet and failed checks on this computer, for stories and bugs, before and after the merge. With the
  first choice alone, the tick would come back whenever failed checks ran again.
- Proven keeps its tick, as its tests did pass. How it works: ADR 0054.

## 2026-12-31 — FEAT-14 Session panes: shaped with the user

- **Layout:** Terminal is a strip under the chat. Changes and Environment share the right slot with the card, one at a
  time, and the Browser pane can stay beside them. The user: like existing ADEs and Claude.
- **Environment has no Commit, Push or Pull.** Agents commit and Featra pushes stories. A commit by a click could take an
  agent's half-done files or make a story unverified again. The terminal is there for the rest.
- **Changes in a chat without a story** shows the project folder's uncommitted changes, and says other chats share it.
- **Only what Featra or the chat's agent started is listed and can be stopped.** No scan for other open ports.
- **Terminals:** several per chat, in tabs. They run on while hidden; quitting ends them, after a warning when one is busy.
- **Line comments collect in the message box and the user sends them**, as annotations do. The card had said each is sent.
- **Find looks in the folded details of tool calls too**, and unfolds the match.
- **Eight stories instead of five:** line comments, background tasks and servers, and context, connected tools and skills
  became their own. Plugins in the Environment pane moved to FEAT-17.

## 2026-12-31 — BUG-154: Proven on an accepted card (user decision)

- **Proven is empty until every criterion has a passing test, also once the user accepted the card.** Until then an accepted
  story showed a tick at Proven, right above "Not proven: 2 not run yet". How it works: ADR 0054.

## 2026-12-31 — STORY-26 Changes pane (developer)

- **View > Changes is left out while no chat is open**, and its shortcut then does nothing. The menu greys only Back and
  Forward, by the user's decision, and leaves out what doesn't apply. Settings lists the shortcut all the same.
- **No file is chosen at first.** Opening one by itself would move under the user while the agent works.
- **A chosen file stays chosen when it no longer has changes.** The pane says so, and shows it again when it has.
- **A draft doesn't take the place of an open Changes pane.** Review draft in the header opens it.
- **A story's own card is in its list**, as the story changes it like any other file.
- **A story merged in more than one round shows each round's lines apart**, as the code between them isn't its own.
- **The feature review's link to GitHub's diff stays.** This pane is a chat's; the review screen has none (2026-11-23 said
  "until the FEAT-14 Changes pane").
- **A story's folder in a rebase is still the story's.** One on a bare commit is when the story's chat works in it
  and the commit is its branch's work, not the feature's or another branch's. Otherwise the pane says that no folder is on
  the story's branch.
- **Commands that agents ask the user to run follow the pane's stricter list of hidden characters.** One list serves both,
  and it is never looser than before. The cost: a command with a direction mark, a soft hyphen, a combining grapheme joiner,
  a rare variation selector, or the flag of England, Scotland or Wales is refused, and the agent is told why. Those cases
  are rare. Titles and texts may still have them, and ordinary emoji still work in commands.
- **A file that can't be read is marked, and the others are listed.** Repositories inside the folder are named, not listed.
- How it follows the folder, what it costs and what it never does: ADR 0078.

## 2027-01-02 — STORY-101 Comment on changed lines (developer)

- **Comments on a story's changes go in a draft in its session**, as annotations do. Only a chat that would refuse the
  message offers none: a merged or cancelled story's, a subagent's, and one whose history is gone.
- **A comment stays with the code it was made on.** It follows that code when it moves, and says so when it changed or
  is no longer among the changes. A renamed file's comments say the latter, as git is asked for no renames.
- **An unfinished comment isn't sent with the message.** It stays at its lines until the user adds or cancels it.
- **With a pane beside the chat, the header's buttons are icons.** Their words are in the tooltips, and come back when
  there is room. It is the same for every pane.
- How it works, and the limits: ADR 0079.
