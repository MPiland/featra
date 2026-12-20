import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_APP_SETTINGS, DEFAULT_UI_STATE } from "@featra/client/bridge";
import { STALL_EVERY_MS, watchStalls } from "@featra/server/slow-log";
import { createLog } from "../src/log.ts";
import { createSettingsStore } from "../src/settings-store.ts";
import { clearCacheAndRestart, resetAppData, type TroubleshootDeps } from "../src/troubleshoot.ts";
import { createAppStateStore, createUiStateStore } from "../src/ui-state-store.ts";

/** Real stores and log in a temporary userData folder; only Electron's session and the relaunch are faked. */
let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "featra-troubleshoot-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function setup() {
  const steps: string[] = [];
  const ui = createUiStateStore(dir);
  const appState = createAppStateStore(dir);
  const settings = createSettingsStore(dir);
  const log = createLog(join(dir, "logs"));
  const deps: TroubleshootDeps = {
    session: {
      clearCache: async () => void steps.push("clearCache"),
      clearStorageData: async () => void steps.push("clearStorageData"),
    },
    stores: [ui, appState, settings],
    log,
    quiet: () => {},
    restart: () => void steps.push("restart"),
  };
  return { steps, ui, appState, settings, log, deps };
}

describe("AC5: Help > Troubleshooting", () => {
  it("Clear Cache and Restart clears the cache, keeps stored settings, then restarts", async () => {
    const { steps, ui, settings, log, deps } = setup();
    await ui.save({ ...DEFAULT_UI_STATE, zoomFactor: 1.5 });
    await settings.save({ ...DEFAULT_APP_SETTINGS, theme: "dark" });
    await clearCacheAndRestart(deps);
    expect((await createSettingsStore(dir).load()).theme).toBe("dark");
    expect(steps).toEqual(["clearCache", "restart"]);
    expect((await createUiStateStore(dir).load()).zoomFactor).toBe(1.5);
    expect(await readFile(log.file, "utf8")).toMatch(/Cache cleared; restarting\n$/);
  });

  it("Reset App Data clears web storage, cache and Featra's state files, keeps the log, then restarts", async () => {
    const { steps, ui, appState, settings, log, deps } = setup();
    await ui.save({ ...DEFAULT_UI_STATE, sidebarCollapsed: true, zoomFactor: 1.5 });
    await appState.save({ trayNoticeShown: true });
    await settings.save({ ...DEFAULT_APP_SETTINGS, closeButton: "quit" });
    log.info("before the reset");
    await resetAppData(deps);
    expect(steps).toEqual(["clearStorageData", "clearCache", "restart"]);
    expect(await createUiStateStore(dir).load()).toEqual(DEFAULT_UI_STATE);
    expect(await createAppStateStore(dir).load()).toEqual({ trayNoticeShown: false });
    expect(await createSettingsStore(dir).load()).toEqual(DEFAULT_APP_SETTINGS);
    expect(await readFile(log.file, "utf8")).toMatch(/before the reset\n.*App data reset; restarting\n$/);
  });
});

/**
 * BUG-83: main's stall watcher logs on its own, and a restart waits on the log's write, so the watcher is stopped
 * before the restart's line: the e2e log check wants that line followed only by "Quitting". The stall watcher and the
 * log are real; only the clock is fake.
 */
describe("BUG-83: nothing logs between a restart's line and the quit", () => {
  afterEach(() => vi.useRealTimers());

  it.each([
    ["Clear Cache and Restart", clearCacheAndRestart, /Cache cleared; restarting\n$/],
    ["Reset App Data", resetAppData, /App data reset; restarting\n$/],
  ] as const)("%s stops the app's stall watcher before its restart line", async (_name, action, last) => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const { log, deps } = setup();
    let t = 0;
    const stalls = watchStalls((m) => log.info(m), { now: () => t, who: "app" });
    let afterLine = false;
    await action({ ...deps, quiet: stalls.stop, restart: () => void (afterLine = true) });
    expect(afterLine).toBe(true);
    t += STALL_EVERY_MS + 4000; // main stalls while it quits
    vi.advanceTimersByTime(STALL_EVERY_MS);
    await log.flush();
    expect(await readFile(log.file, "utf8")).toMatch(last);
  });
});
