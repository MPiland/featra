import { app, clipboard, ipcMain, nativeTheme, shell } from "electron";
import {
  EDIT_COMMANDS,
  IPC,
  normalizeAppSettings,
  normalizeUiState,
  normalizeWorkOverrides,
  sizeButtonAction,
  THEME_CHOICES,
  WORK_SETTING_KEYS,
  type AppSettings,
  type AppSettingsSave,
  type ProjectSettings,
  type ProjectsResult,
  type ProjectsSnapshot,
  type SettingsSnapshot,
} from "@featra/client/bridge";
import { normalizeZoom } from "@featra/client/zoom";
import { httpsLink, isOneOf, toText } from "@featra/work-format";
import { registerAttachmentsIpc } from "./attachments-ipc.ts";
import { registerBrowserIpc } from "./browser-ipc.ts";
import { registerDictationIpc } from "./dictation-ipc.ts";
import { copyable } from "./copy-text.ts";
import { loggedEndpoint } from "./endpoint-log.ts";
import { openEvidenceFile, type EvidenceShell } from "./evidence-open.ts";
import { openPreview } from "./dev-pages.ts";
import { fromOurWindow } from "./our-window.ts";
import { pickFolder } from "./folder-dialog.ts";
import { closeToTraySupport, type Lifecycle } from "./lifecycle.ts";
import type { Log } from "./log.ts";
import type { Notifier } from "./notifier.ts";
import type { ProjectRegistry } from "./project-registry.ts";
import type { ServerProcess } from "./server-process.ts";
import { readProjectSettings, saveAppSettings, writeProjectValue, type SettingsStore } from "./settings-store.ts";
import { e2e, testHooks } from "./test-hooks.ts";
import { clearCacheAndRestart, resetAppData, type TroubleshootDeps } from "./troubleshoot.ts";
import type { UiStateStore } from "./ui-state-store.ts";

/** In E2E runs an evidence file given to the OS is recorded, by how, instead (STORY-72). */
const recordedShell: EvidenceShell = {
  openPath: async (file) => (testHooks.openedFiles.push({ how: "open", file }), ""),
  showItemInFolder: (file) => void testHooks.openedFiles.push({ how: "show", file }),
};
import { windowState } from "./window.ts";

export interface MainDeps {
  store: UiStateStore;
  lifecycle: Lifecycle;
  log: Log;
  troubleshoot: TroubleshootDeps;
  projects: ProjectRegistry;
  server: ServerProcess;
  notifier: Notifier;
  settings: {
    store: SettingsStore;
    current: () => AppSettings;
    /** Whether this Featra checks for updates (update-host.ts), for Settings > General > Check for updates automatically. */
    checksForUpdates: boolean;
    /** Applies stored app settings: the close button at once (the page applies the theme). */
    apply: (next: AppSettings) => void;
  };
}

/** The folders the server may act on for the page: every project on the list. */
export const allowedDirs = (snapshot: ProjectsSnapshot): string[] => snapshot.projects.map((p) => p.dir);

const notOpen = (dir: unknown): ProjectSettings => ({
  dir: toText(dir),
  overrides: {},
  error: "Not an open project.",
});

/** Answers the page's calls (see `IPC` in the client's bridge). Every payload is checked: the page is not trusted. */
export function registerIpc({ store, lifecycle, log, troubleshoot, projects, server, notifier, settings }: MainDeps) {
  ipcMain.handle(IPC.uiStateLoad, () => store.load());
  ipcMain.handle(IPC.uiStateSave, (_e, state: unknown) => store.save(normalizeUiState(state)));
  ipcMain.on(IPC.windowMinimize, (e) => fromOurWindow(e)?.minimize());
  ipcMain.handle(IPC.windowGetState, (e) => {
    const win = fromOurWindow(e);
    return win ? windowState(win) : undefined;
  });
  ipcMain.on(IPC.windowToggleMaximize, (e) => {
    const win = fromOurWindow(e);
    if (!win) return;
    const action = sizeButtonAction(windowState(win));
    if (action === "leaveFullScreen") win.setFullScreen(false);
    else if (action === "unmaximize") win.unmaximize();
    else win.maximize();
  });
  ipcMain.on(IPC.windowClose, (e) => fromOurWindow(e)?.close());
  ipcMain.on(IPC.windowToggleFullScreen, (e) => {
    const win = fromOurWindow(e);
    win?.setFullScreen(!win.isFullScreen());
  });
  ipcMain.on(IPC.windowSetZoom, (e, factor: unknown) => e.sender.setZoomFactor(normalizeZoom(factor)));
  ipcMain.on(IPC.windowSetTheme, (_e, theme: unknown) => {
    if (isOneOf(THEME_CHOICES, theme)) nativeTheme.themeSource = theme;
  });
  // The same webContents calls Electron's undo/redo/cut/copy/paste/selectAll menu roles make: they act on the
  // focused field.
  ipcMain.on(IPC.edit, (e, command: unknown) => {
    if (isOneOf(EDIT_COMMANDS, command)) e.sender[command]();
  });
  ipcMain.handle(IPC.settingsLoad, (): SettingsSnapshot => ({
    app: settings.current(),
    closeToTray: closeToTraySupport(lifecycle, process.platform),
    checksForUpdates: settings.checksForUpdates,
  }));
  // The server reads the app defaults from the data folder; it is told they changed (STORY-59: auto-merge turned on).
  // A save that fails applies nothing; the page is answered with what is stored and why (BUG-32).
  ipcMain.handle(IPC.settingsSaveApp, async (_e, next: unknown): Promise<AppSettingsSave> => {
    const { store: stored, current, apply } = settings;
    const saved = await saveAppSettings(stored, current, normalizeAppSettings(next), apply, (m) => log.info(m));
    if (saved.error === null) server.settingsChanged();
    return saved;
  });
  // The page may only reach projects on the list: the folders the user opened or created.
  const knownProject = projects.has;
  // A project's switches only its user may turn on are kept in the app's data folder (ADR 0050).
  const dataDir = app.getPath("userData");
  ipcMain.handle(IPC.settingsLoadProject, (_e, dir: unknown) =>
    knownProject(dir) ? readProjectSettings(dir, dataDir) : notOpen(dir),
  );
  // The server is told a project's setting changed too: a chat's agent learns its browser tools changed (STORY-40).
  ipcMain.handle(IPC.settingsSetProjectValue, async (_e, dir: unknown, key: unknown, value: unknown) => {
    if (!knownProject(dir)) return notOpen(dir);
    if (!isOneOf(WORK_SETTING_KEYS, key)) return readProjectSettings(dir, dataDir);
    const valid = value === null ? null : normalizeWorkOverrides({ [key]: value })[key];
    if (valid === undefined) return readProjectSettings(dir, dataDir);
    const written = await writeProjectValue(dir, key, valid, dataDir, { log: (m) => log.info(m) });
    if (!written.saveError) server.settingsChanged();
    return written;
  });
  ipcMain.handle(IPC.projectsList, () => projects.snapshot());
  // After a change to the list, the server learns it before the page does: the page's next call may be about the
  // folder just opened.
  const logged = (action: string) => async (result: ProjectsResult) => {
    const current = projects.current();
    log.info(result.ok && current ? `${action}: ${current.dir}` : `${action} failed`);
    if (result.ok) await server.setProjects(allowedDirs(result.projects));
    return result;
  };
  ipcMain.handle(IPC.projectsSwitch, (_e, dir: unknown) => projects.switchTo(dir).then(logged("Project")));
  ipcMain.handle(IPC.projectsOpenFolder, async (e) => {
    const dir = await pickFolder(fromOurWindow(e), { title: "Open Folder", button: "Open" });
    return dir === null ? null : projects.open(dir).then(logged("Opened folder"));
  });
  ipcMain.handle(IPC.projectsChooseLocation, (e, from: unknown) =>
    pickFolder(fromOurWindow(e), { title: "Choose Location", button: "Choose", from: toText(from) || undefined }),
  );
  ipcMain.handle(IPC.projectsCreate, (_e, location: unknown, name: unknown) =>
    projects.create(location, name).then(logged("New project")),
  );
  ipcMain.handle(
    IPC.serverEndpoint,
    loggedEndpoint(server.endpoint, (m) => log.info(m)),
  );
  ipcMain.on(IPC.notificationsAsked, (_e, item: unknown) => notifier.asked(item));
  ipcMain.handle(IPC.appInfo, () => ({ name: "Featra", version: app.getVersion() }));
  ipcMain.on(IPC.appReload, (e) => e.sender.reload());
  ipcMain.on(IPC.appToggleDevTools, (e) => e.sender.toggleDevTools());
  ipcMain.on(IPC.appShowLogs, () => {
    // Flush first, so the file exists and holds everything logged so far.
    void log.flush().then(() => {
      if (e2e) testHooks.shownInFolder.push(log.file);
      else shell.showItemInFolder(log.file);
    });
  });
  ipcMain.on(IPC.appOpenExternal, (_e, url: unknown) => {
    // Only an https link reaches the OS browser; nothing else the window sends is opened.
    const link = httpsLink(url);
    if (!link) return;
    if (e2e) testHooks.openedExternal.push(link);
    else void shell.openExternal(link);
  });
  ipcMain.on(IPC.appOpenEvidence, (_e, file: unknown) => {
    // Only the server's copy of an evidence file, in the data folder, reaches the OS (STORY-72, ADR 0043).
    void openEvidenceFile(app.getPath("userData"), file, e2e ? recordedShell : shell, (m) => log.info(m));
  });
  // Only a dev server on this computer opens in a Preview window (STORY-25).
  ipcMain.on(IPC.appOpenPreview, (_e, url: unknown, title: unknown) => openPreview(url, title));
  ipcMain.on(IPC.appCopyText, (_e, text: unknown) => {
    // Only put on the clipboard: Featra never runs what it copies (STORY-68). No more than a command is copied.
    const copied = copyable(text);
    if (copied === null) return;
    if (e2e) testHooks.copied.push(copied);
    else void clipboard.writeText(copied);
  });
  // The Browser pane's page (STORY-74).
  registerBrowserIpc(app.getPath("userData"), (m) => log.info(m));
  registerAttachmentsIpc(app.getPath("userData"), (m) => log.info(m));
  registerDictationIpc();
  ipcMain.on(IPC.appClearCacheAndRestart, () => void clearCacheAndRestart(troubleshoot));
  ipcMain.on(IPC.appResetAppData, () => void resetAppData(troubleshoot));
  ipcMain.on(IPC.appQuit, () => lifecycle.quit());
}
