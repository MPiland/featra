// The host's settings stores, as a fake for the harness: app settings and each project's overrides, in memory.
import { act } from "react";
import {
  DEFAULT_APP_SETTINGS,
  normalizeWorkOverrides,
  type AppSettings,
  type FeatraBridge,
  type SettingsSnapshot,
} from "../src/bridge.ts";
import type { HostOptions } from "./harness-options.ts";

/** Waits until the test lets this save answer. */
const held = (list: (() => void)[]) => new Promise<void>((r) => list.push(r));

/**
 * Saves pass, fail (`failedSaves`) or throw (`throwingSaves`) as the host is when they answer. Slow saves are held:
 * `answerAppSave(n)` and `answerProjectWrite(n)` let the `n`th (from 0) answer on its own, `releaseWrites()` lets every
 * project write through from then on.
 */
export function fakeSettingsHost(host: HostOptions) {
  const appSaves: AppSettings[] = [];
  const projectFiles = new Map(Object.entries(host.projectFiles ?? {}));
  const projectSettings = (dir: string) => ({
    dir,
    overrides: { ...projectFiles.get(dir) },
    error: host.brokenProjects?.[dir] ?? null,
  });
  const heldAppSaves: (() => void)[] = [];
  const heldProjectWrites: (() => void)[] = [];
  let writesReleased = false;
  const settings: FeatraBridge["settings"] = {
    load: async (): Promise<SettingsSnapshot> => ({
      app: appSaves.at(-1) ?? DEFAULT_APP_SETTINGS,
      closeToTray: host.closeToTray === undefined ? { available: true, place: "tray" } : host.closeToTray,
      checksForUpdates: host.checksForUpdates ?? true,
    }),
    saveApp: async (s) => {
      if (host.slowAppSaves) await held(heldAppSaves);
      if (host.throwingSaves) throw new Error("Error invoking remote method 'settings:save-app'");
      if (host.failedSaves) return { app: appSaves.at(-1) ?? DEFAULT_APP_SETTINGS, error: host.failedSaves };
      appSaves.push(s);
      return { app: s, error: null };
    },
    loadProject: async (dir) => projectSettings(dir),
    setProjectValue: async (dir, key, value) => {
      if (host.slowProjectWrites && !writesReleased) await held(heldProjectWrites);
      if (host.throwingSaves) throw new Error("Error invoking remote method 'settings:set-project-value'");
      if (host.failedSaves) return { ...projectSettings(dir), saveError: host.failedSaves };
      if (host.brokenProjects?.[dir]) return projectSettings(dir);
      const next: Record<string, unknown> = { ...projectFiles.get(dir) };
      if (value === null) delete next[key];
      else next[key] = value;
      projectFiles.set(dir, normalizeWorkOverrides(next));
      return projectSettings(dir);
    },
  };
  return {
    settings,
    appSaves,
    projectFiles,
    releaseWrites: () =>
      act(async () => {
        writesReleased = true;
        for (const write of heldProjectWrites) write();
      }),
    answerAppSave: (n: number) => act(async () => heldAppSaves[n]?.()),
    answerProjectWrite: (n: number) => act(async () => heldProjectWrites[n]?.()),
  };
}
