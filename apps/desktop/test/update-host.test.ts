/**
 * STORY-90: what main answers when the window asks for a check (Help > Check for Updates). Only the platform is faked:
 * Electron's IPC and app, and electron-updater, which here fails to load.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IPC, type UpdateCheck } from "@featra/client/bridge";
import { startUpdateHost } from "../src/update-host.ts";

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (e: unknown) => unknown>(),
  /** Whether the asking window is one of Featra's own. */
  ours: true,
  /** The app's event handlers: `will-quit` stops the checks. */
  appEvents: new Map<string, () => void>(),
}));

vi.mock("electron", () => ({
  app: {
    isPackaged: true,
    getVersion: () => "0.2.0",
    on: (event: string, handler: () => void) => void electron.appEvents.set(event, handler),
  },
  ipcMain: {
    handle: (channel: string, handler: (e: unknown) => unknown) => void electron.handlers.set(channel, handler),
    on: (channel: string, handler: (e: unknown) => unknown) => void electron.handlers.set(channel, handler),
  },
  session: { fromPartition: () => ({ fetch: () => Promise.reject(new Error("offline")) }) },
  BrowserWindow: { fromWebContents: () => (electron.ours ? {} : null) },
}));

/** electron-updater failing as it loads: the update source is there, but its updater never starts. */
const brokenUpdater = vi.hoisted(() => {
  const reason = "electron-updater didn't load";
  return function Broken(): never {
    throw new Error(reason);
  };
});
vi.mock("electron-updater", () => ({ AppImageUpdater: brokenUpdater, NsisUpdater: brokenUpdater }));

beforeEach(() => {
  electron.handlers.clear();
  electron.appEvents.clear();
  electron.ours = true;
});
afterEach(() => electron.appEvents.get("will-quit")?.());

/** The window asking main for a check. */
const check = () => electron.handlers.get(IPC.updatesCheck)!({ sender: {} }) as Promise<UpdateCheck>;

/** Starts the host for a run on `platform` with `env`, and asks it for a check as the window does. */
function host(platform: string, env: NodeJS.ProcessEnv) {
  const log: string[] = [];
  const started = startUpdateHost({
    log: (m) => void log.push(m),
    window: () => undefined,
    automatic: () => false,
    env,
    platform,
  });
  return { ...started, log, check };
}

describe("main's answer to Help > Check for Updates (STORY-90)", () => {
  it("says Featra doesn't update itself where there is no update source (an unpacked Linux build)", async () => {
    const run = host("linux", {});
    expect(run.checksForUpdates).toBe(false);
    expect(await run.check()).toEqual({ kind: "unavailable" });
    expect(run.log).toEqual([]);
  });

  it("says the check failed, not that Featra doesn't update itself, when its updater didn't start", async () => {
    const run = host("linux", { APPIMAGE: "/home/me/Featra.AppImage" });
    expect(run.checksForUpdates).toBe(true);
    expect(await run.check()).toEqual({ kind: "checkFailed" });
    expect(run.log).toContain("Updates: couldn't start: electron-updater didn't load");
  });

  it("checks on macOS too, without loading electron-updater, as it only says a release is out (STORY-92)", async () => {
    const run = host("darwin", {});
    expect(run.checksForUpdates).toBe(true);
    expect(await run.check()).toEqual({ kind: "checking" });
    expect(run.log).toContain("Updates: checking https://github.com/MPiland/featra");
    expect(run.log.filter((m) => m.startsWith("Updates: couldn't start"))).toEqual([]);
  });

  it("answers a window that isn't Featra's as if there were nothing to check", async () => {
    const run = host("linux", { APPIMAGE: "/home/me/Featra.AppImage" });
    electron.ours = false;
    expect(await run.check()).toEqual({ kind: "unavailable" });
  });
});
