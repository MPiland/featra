import { app, ipcMain } from "electron";
import {
  IPC,
  normalizeAppSettings,
  normalizeWorkOverrides,
  WORK_SETTING_KEYS,
  type AppSettings,
  type AppSettingsSave,
  type ProjectSettings,
  type SettingsSnapshot,
} from "@featra/client/bridge";
import { isOneOf, toText } from "@featra/work-format";
import { closeToTraySupport, type Lifecycle } from "./lifecycle.ts";
import type { Log } from "./log.ts";
import type { ProjectRegistry } from "./project-registry.ts";
import type { ServerProcess } from "./server-process.ts";
import { readProjectSettings, saveAppSettings, writeProjectValue, type SettingsStore } from "./settings-store.ts";

export interface SettingsDeps {
  store: SettingsStore;
  current: () => AppSettings;
  /** Whether this Featra checks for updates (update-host.ts), for Settings > General > Check for updates automatically. */
  checksForUpdates: boolean;
  /** Applies stored app settings: the close button at once (the page applies the theme). */
  apply: (next: AppSettings) => void;
}

export interface SettingsIpcDeps {
  lifecycle: Lifecycle;
  log: Pick<Log, "info">;
  projects: Pick<ProjectRegistry, "has">;
  server: Pick<ServerProcess, "settingsChanged">;
  settings: SettingsDeps;
}

const notOpen = (dir: unknown): ProjectSettings => ({
  dir: toText(dir),
  overrides: {},
  error: "Not an open project.",
});

/** Answers Settings' calls: app settings, and the overrides of projects on the list. */
export function registerSettingsIpc({ lifecycle, log, projects, server, settings }: SettingsIpcDeps) {
  ipcMain.handle(IPC.settingsLoad, (): SettingsSnapshot => ({
    app: settings.current(),
    closeToTray: closeToTraySupport(lifecycle, process.platform),
    checksForUpdates: settings.checksForUpdates,
  }));
  // The server reads the app defaults from the data folder; it is told they changed (STORY-59: auto-merge turned on).
  // A save that fails applies nothing; the page is answered with what is stored and why (BUG-32). A close while it
  // runs waits for it, so it follows the Close button just picked (BUG-86).
  ipcMain.handle(IPC.settingsSaveApp, async (_e, next: unknown): Promise<AppSettingsSave> => {
    const { store: stored, current, apply } = settings;
    const saving = saveAppSettings(stored, current, normalizeAppSettings(next), apply, (m) => log.info(m));
    lifecycle.holdCloseUntil(saving);
    const saved = await saving;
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
}
