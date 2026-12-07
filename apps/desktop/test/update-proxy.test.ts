/**
 * BUG-58: an update check reads the releases feed through a session that keeps the system's proxy settings, not
 * through Electron's default session, which BUG-40 set to connect directly (ADR 0046). Real code: main's window
 * sessions (window.ts) and update host. Faked is only the platform: Electron's sessions, which keep the proxy setting
 * they were given and record each request with it, its IPC and app.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IPC, type UpdateCheck } from "@featra/client/bridge";
import { startUpdateHost, UPDATES_PARTITION } from "../src/update-host.ts";
import { prepareWindowSession, WINDOW_PARTITION } from "../src/window.ts";

/** Chromium's setting for a session nothing has set: the command line's proxy switches, else the system's settings. */
const SYSTEM = "system";

const electron = vi.hoisted(() => {
  const requests: { session: string; proxy: string; url: string }[] = [];
  const made: string[] = [];
  let asked: (() => void) | null = null;
  const fakeSession = (name: string) => {
    const s = {
      proxy: "system",
      setProxy: async (config: { mode: string }) => void (s.proxy = config.mode),
      setPermissionRequestHandler: () => {},
      setPermissionCheckHandler: () => {},
      fetch: async (url: string) => {
        requests.push({ session: name, proxy: s.proxy, url });
        asked?.();
        return new Response("<feed></feed>", { status: 200 });
      },
    };
    return s;
  };
  const sessions = new Map<string, ReturnType<typeof fakeSession>>();
  const defaultSession = fakeSession("default");
  return {
    requests,
    made,
    defaultSession,
    /** Resolves at the next request any session makes. */
    nextRequest: () => new Promise<void>((resolve) => (asked = resolve)),
    fromPartition(name: string) {
      made.push(name);
      if (!sessions.has(name)) sessions.set(name, fakeSession(name));
      return sessions.get(name)!;
    },
    reset() {
      requests.length = 0;
      made.length = 0;
      sessions.clear();
      defaultSession.proxy = "system";
    },
    handlers: new Map<string, (e: unknown) => unknown>(),
    appEvents: new Map<string, () => void>(),
  };
});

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
  // Electron's net.fetch is a request through the default session.
  net: { fetch: (url: string) => electron.defaultSession.fetch(url) },
  session: {
    fromPartition: (name: string) => electron.fromPartition(name),
    get defaultSession() {
      return electron.defaultSession;
    },
  },
  BrowserWindow: { fromWebContents: () => ({}) },
  nativeTheme: { shouldUseDarkColors: false },
}));

beforeEach(() => {
  electron.reset();
  electron.handlers.clear();
  electron.appEvents.clear();
});
afterEach(() => electron.appEvents.get("will-quit")?.());

const FEED = "http://127.0.0.1:9/MPiland/featra";

/** Main as it starts: the window's sessions are prepared, then the update host starts with automatic checks off. */
async function startMain(env: NodeJS.ProcessEnv) {
  await prepareWindowSession();
  startUpdateHost({ log: () => {}, window: () => undefined, automatic: () => false, env, platform: "linux" });
}

/** The window asking main for a check (Help > Check for Updates). */
const check = () => electron.handlers.get(IPC.updatesCheck)!({ sender: {} }) as Promise<UpdateCheck>;

describe("update checks behind a proxy (BUG-58)", () => {
  it("read the releases feed through a session that keeps the system's proxy settings, not the direct one", async () => {
    await startMain({ FEATRA_E2E: "1", FEATRA_UPDATE_FEED: FEED });
    const asked = electron.nextRequest();
    await check();
    await asked;
    expect(electron.requests).toEqual([{ session: UPDATES_PARTITION, proxy: SYSTEM, url: `${FEED}/releases.atom` }]);
    // BUG-40 stays: the window's session and the default one still connect directly.
    expect(electron.fromPartition(WINDOW_PARTITION).proxy).toBe("direct");
    expect(electron.defaultSession.proxy).toBe("direct");
  });

  it("make no update session before the first check, so nothing looks up the proxy settings at startup", async () => {
    await startMain({ FEATRA_E2E: "1", FEATRA_UPDATE_FEED: FEED });
    expect(electron.made.filter((name) => name !== WINDOW_PARTITION)).toEqual([]);
    expect(electron.requests).toEqual([]);
  });

  it("make no update session in a run without an update source, such as startup-proxy.spec.ts", async () => {
    await startMain({ FEATRA_E2E: "1" });
    expect(await check()).toEqual({ kind: "unavailable" });
    expect(electron.made.filter((name) => name !== WINDOW_PARTITION)).toEqual([]);
  });
});
