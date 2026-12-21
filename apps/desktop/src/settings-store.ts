import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { configOverrides, errorMessage, isRecord } from "@featra/work-format";
import {
  normalizeAppSettings,
  normalizeWorkOverrides,
  type AppSettings,
  type AppSettingsSave,
  type ProjectSettings,
  type WorkSettingKey,
  type WorkSettings,
} from "@featra/client/bridge";
import { configFile, CONFIG_PATH, isMissing, writeConfigValue } from "@featra/server/config-writer";
import { createJsonStore, type JsonStore, type JsonStoreIo } from "@featra/server/json-store";
import { createProjectSwitches, isProjectSwitch } from "@featra/server/project-switches";
import { saveFailedReason } from "./save-failed.ts";

export type SettingsStore = JsonStore<AppSettings>;

/**
 * App settings: `settings.json` in the user's config folder (Electron's userData; run from source,
 * %APPDATA%\@featra\desktop, ~/Library/Application Support/@featra/desktop, ~/.config/@featra/desktop, see
 * `app-name.ts`). Free of Electron imports.
 *
 * The theme used to live in `ui-state.json` (STORY-18). A profile with no settings file yet takes the theme from there,
 * once, so a pinned theme survives the move.
 */
export function createSettingsStore(dir: string, io?: JsonStoreIo): SettingsStore {
  const store = createJsonStore(dir, "settings.json", normalizeAppSettings, io);
  return {
    ...store,
    file: store.file,
    get pending() {
      return store.pending;
    },
    async load() {
      if (await exists(store.file)) return store.load();
      try {
        const legacy: unknown = JSON.parse(await readFile(join(dir, "ui-state.json"), "utf8"));
        return normalizeAppSettings({ theme: isRecord(legacy) ? legacy.theme : undefined });
      } catch {
        return normalizeAppSettings(undefined);
      }
    },
  };
}

/**
 * Stores new app settings, then applies them (BUG-32). A save that fails, after the store's retries, applies nothing:
 * the answer has the settings still stored (`current` once the save has failed, so a save queued before it counts) and
 * a short reason (save-failed.ts), so Settings shows the saved value and says it wasn't saved; `log` gets the full error.
 */
export async function saveAppSettings(
  store: SettingsStore,
  current: () => AppSettings,
  next: AppSettings,
  apply: (next: AppSettings) => void,
  log: (line: string) => void,
): Promise<AppSettingsSave> {
  try {
    await store.save(next);
  } catch (err) {
    log(`App settings not saved: ${message(err)}`);
    return { app: current(), error: saveFailedReason(err) };
  }
  apply(next);
  return { app: next, error: null };
}

const exists = (file: string) =>
  access(file).then(
    () => true,
    () => false,
  );

export { CONFIG_PATH };

const message = errorMessage;

/**
 * Reads the project's work-setting overrides: from `.featra/config.yaml`, and the switches only its user may turn on
 * (`browserTools`) from `dataDir` (project-switches.ts), never from the config. No file means no overrides.
 */
export async function readProjectSettings(projectDir: string, dataDir: string): Promise<ProjectSettings> {
  const browserTools = await createProjectSwitches(dataDir).read(projectDir, "browserTools");
  const local = browserTools === undefined ? {} : { browserTools };
  const fromConfig = await readConfigSettings(projectDir);
  return { ...fromConfig, overrides: { ...fromConfig.overrides, ...local } };
}

async function readConfigSettings(projectDir: string): Promise<ProjectSettings> {
  let text: string;
  try {
    text = await readFile(configFile(projectDir), "utf8");
  } catch (err) {
    if (isMissing(err)) return { dir: projectDir, overrides: {}, error: null };
    return { dir: projectDir, overrides: {}, error: message(err) };
  }
  try {
    const { browserTools: _local, ...overrides } = normalizeWorkOverrides(configOverrides(text));
    return { dir: projectDir, overrides, error: null };
  } catch (err) {
    return { dir: projectDir, overrides: {}, error: message(err) };
  }
}

/**
 * Overrides one work setting for the project, or removes the override (`null`): in its `.featra/config.yaml`, edited in
 * place by the server's config writer (a file that can't be read is left alone and its error returned), or in `dataDir`
 * for a switch only its user may turn on. A write that fails (BUG-32), after the stores' retries, answers with what the
 * files still hold and a short reason (`saveError`), so Settings shows the saved value and says it wasn't saved; `log`
 * gets the full error. `io` fakes the platform's file writes in tests.
 */
export async function writeProjectValue<K extends WorkSettingKey>(
  projectDir: string,
  key: K,
  value: WorkSettings[K] | null,
  dataDir: string,
  { io, log = () => {} }: { io?: JsonStoreIo; log?: (line: string) => void } = {},
): Promise<ProjectSettings> {
  let error: string | null = null;
  try {
    if (isProjectSwitch(key)) {
      await createProjectSwitches(dataDir).write(projectDir, key, typeof value === "boolean" ? value : null);
    } else {
      ({ error } = await writeConfigValue(projectDir, key, value, io));
    }
  } catch (err) {
    log(`Project setting not saved (${projectDir}): ${message(err)}`);
    return { ...(await readProjectSettings(projectDir, dataDir)), saveError: saveFailedReason(err) };
  }
  const settings = await readProjectSettings(projectDir, dataDir);
  return error === null ? settings : { ...settings, error };
}
