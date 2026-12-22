/**
 * BUG-86: the Close button changed, and the window closed before the change was saved. Real lifecycle, real settings
 * IPC and a real settings store in a temporary folder; only Electron (its IPC and data folder), the OS window and the
 * platform's rename are faked. The rename is held, as a slow disk or a file another program has open holds it, so the
 * close comes while the save is still running.
 */
import { mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_APP_SETTINGS, IPC, type AppSettings, type AppSettingsSave } from "@featra/client/bridge";
import { closesToTray, createLifecycle } from "../src/lifecycle.ts";
import { registerSettingsIpc } from "../src/settings-ipc.ts";
import { createSettingsStore } from "../src/settings-store.ts";
import { deferred, FakeWindow, settled } from "./fake-window.ts";

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (e: unknown, ...args: unknown[]) => unknown>(),
  userData: "",
}));

vi.mock("electron", () => ({
  ipcMain: { handle: (channel: string, handler: () => unknown) => void electron.handlers.set(channel, handler) },
  app: { getPath: () => electron.userData },
}));

beforeEach(async () => {
  electron.handlers.clear();
  electron.userData = await mkdtemp(join(tmpdir(), "featra-close-"));
});
afterEach(async () => {
  await rm(electron.userData, { recursive: true, force: true });
});

/** A rename that waits until `release` is called, then renames for real. */
function heldRename(real: typeof rename) {
  const held = deferred();
  const move = (async (from, to) => {
    await held.promise;
    return real(from, to);
  }) as typeof rename;
  return { move, release: () => held.resolve() };
}

/** Featra on `platform` with `stored` saved, its Settings IPC registered, and its window managed. */
async function featra(platform: string, stored: AppSettings, failing = false) {
  const gate = heldRename(
    failing
      ? async () => {
          throw Object.assign(new Error("EACCES: permission denied, rename"), { code: "EACCES" });
        }
      : rename,
  );
  await createSettingsStore(electron.userData).save(stored);
  let current = stored;
  const lifecycle = createLifecycle({
    platform,
    closeToTray: closesToTray(stored),
    trayAvailable: true,
    noticeShown: true,
    notify: () => {},
    rememberNotice: () => {},
    exit: () => {},
  });
  registerSettingsIpc({
    lifecycle,
    log: { info: () => {} },
    projects: { has: (_dir: unknown): _dir is string => false },
    server: { settingsChanged: () => {} },
    settings: {
      store: createSettingsStore(electron.userData, { rename: gate.move, pause: async () => {} }),
      current: () => current,
      checksForUpdates: false,
      apply(next) {
        current = next;
        lifecycle.setCloseToTray(closesToTray(next));
      },
    },
  });
  const win = new FakeWindow();
  lifecycle.manage(win);
  const save = (next: AppSettings) => electron.handlers.get(IPC.settingsSaveApp)!({}, next) as Promise<AppSettingsSave>;
  return { win, gate, save, lifecycle };
}

const tray: AppSettings = { ...DEFAULT_APP_SETTINGS, closeButton: "tray" };
const quit: AppSettings = { ...DEFAULT_APP_SETTINGS, closeButton: "quit" };

describe("BUG-86: a close while a Close button change is being saved follows the change", () => {
  it.each(["darwin", "win32", "linux"])(
    "set to Quit, then closed before the save lands: the window closes on %s",
    async (platform) => {
      const { win, gate, save } = await featra(platform, tray);
      const saving = save(quit);
      win.tryClose();
      gate.release();
      expect(await saving).toEqual({ app: quit, error: null });
      await settled();
      expect(win.calls).toEqual(["close"]);
      expect(win.destroyed).toBe(true);
    },
  );

  it("set back to keep running, then closed before the save lands: the window hides", async () => {
    const { win, gate, save } = await featra("darwin", quit);
    const saving = save(tray);
    expect(win.tryClose()).toBe("kept");
    gate.release();
    await saving;
    await settled();
    expect(win.calls).toEqual(["close", "hide"]);
    expect(win.destroyed).toBe(false);
  });

  it("a save that fails: the close follows the choice still stored", async () => {
    const { win, gate, save } = await featra("darwin", tray, true);
    const saving = save(quit);
    expect(win.tryClose()).toBe("kept");
    gate.release();
    expect((await saving).app).toEqual(tray);
    await settled();
    expect(win.calls).toEqual(["close", "hide"]);
  });

  it("a quit (Cmd+Q) while the save runs closes the window at once, and nothing closes it again", async () => {
    const { win, gate, save, lifecycle } = await featra("darwin", tray);
    const saving = save(quit);
    lifecycle.onBeforeQuit();
    expect(win.tryClose()).toBe("closed");
    gate.release();
    await saving;
    await settled();
    expect(win.calls).toEqual([]);
  });
});
