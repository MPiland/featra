/**
 * STORY-90: what main answers when the window asks for a check (Help > Check for Updates). Only the platform is faked:
 * Electron's IPC and app, and electron-updater, which here fails to load.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { IPC, type UpdateCheck } from "@featra/client/bridge";
import { startUpdateHost } from "../src/update-host.ts";

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (e: unknown) => unknown>(),
  /** Whether the asking window is one of Featra's own. */
  ours: true,
}));

vi.mock("electron", () => ({
  app: { isPackaged: true, getVersion: () => "0.2.0", on: () => {} },
  ipcMain: {
    handle: (channel: string, handler: (e: unknown) => unknown) => void electron.handlers.set(channel, handler),
    on: (channel: string, handler: (e: unknown) => unknown) => void electron.handlers.set(channel, handler),
  },
  net: { fetch: () => Promise.reject(new Error("offline")) },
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
  electron.ours = true;
});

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
  it("says Featra doesn't update itself where there is no update source (macOS until STORY-92)", async () => {
    const run = host("darwin", {});
    expect(run.updatesItself).toBe(false);
    expect(await run.check()).toEqual({ kind: "unavailable" });
    expect(run.log).toEqual([]);
  });

  it("says the check failed, not that Featra doesn't update itself, when its updater didn't start", async () => {
    const run = host("linux", { APPIMAGE: "/home/me/Featra.AppImage" });
    expect(run.updatesItself).toBe(true);
    expect(await run.check()).toEqual({ kind: "checkFailed" });
    expect(run.log).toContain("Updates: couldn't start: electron-updater didn't load");
  });

  it("answers a window that isn't Featra's as if there were nothing to check", async () => {
    const run = host("linux", { APPIMAGE: "/home/me/Featra.AppImage" });
    electron.ours = false;
    expect(await run.check()).toEqual({ kind: "unavailable" });
  });
});
