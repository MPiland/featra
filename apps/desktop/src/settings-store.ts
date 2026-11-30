import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { configOverrides, errorMessage, isRecord } from "@featra/work-format";
import {
  normalizeAppSettings,
  normalizeWorkOverrides,
  type AppSettings,
  type ProjectSettings,
  type WorkSettingKey,
  type WorkSettings,
} from "@featra/client/bridge";
import { configFile, CONFIG_PATH, isMissing, writeConfigValue } from "@featra/server/config-writer";
import { createJsonStore, type JsonStore } from "@featra/server/json-store";
import { createProjectSwitches, isProjectSwitch } from "@featra/server/project-switches";

export type SettingsStore = JsonStore<AppSettings>;

/**
 * App settings: `settings.json` in the user's config folder (Electron's userData; run from source,
 * %APPDATA%\@featra\desktop, ~/Library/Application Support/@featra/desktop, ~/.config/@featra/desktop, see
 * `app-name.ts`). Free of Electron imports.
 *
 * The theme used to live in `ui-state.json` (STORY-18). A profile with no settings file yet takes the theme from there,
 * once, so a pinned theme survives the move.
 */
export function createSettingsStore(dir: string): SettingsStore {
  const store = createJsonStore(dir, "settings.json", normalizeAppSettings);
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
 * for a switch only its user may turn on.
 */
export async function writeProjectValue<K extends WorkSettingKey>(
  projectDir: string,
  key: K,
  value: WorkSettings[K] | null,
  dataDir: string,
): Promise<ProjectSettings> {
  if (isProjectSwitch(key)) {
    await createProjectSwitches(dataDir).write(projectDir, key, typeof value === "boolean" ? value : null);
    return readProjectSettings(projectDir, dataDir);
  }
  const { error } = await writeConfigValue(projectDir, key, value);
  const settings = await readProjectSettings(projectDir, dataDir);
  return error === null ? settings : { ...settings, error };
}
