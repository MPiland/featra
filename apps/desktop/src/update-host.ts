import { app, ipcMain, net, type BrowserWindow } from "electron";
import { CHECKING, IPC, NO_UPDATE, UNAVAILABLE, type UpdateCheck, type UpdateState } from "@featra/client/bridge";
import { fromOurWindow } from "./our-window.ts";
import { testHooks } from "./test-hooks.ts";
import {
  libraryUpdater,
  notInstalling,
  recordingUpdater,
  updateMode,
  updateSource,
  type UpdateSource,
} from "./updater.ts";
import { startUpdates, type Updater, type UpdateMode, type UpdateService } from "./updates.ts";

/**
 * Reads a URL through Electron's network stack. The update service bounds the wait and aborts `signal` when it gives up
 * (update-deadline.ts).
 */
async function fetchText(url: string, signal: AbortSignal): Promise<string> {
  const res = await net.fetch(url, { signal });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.text();
}

interface HostOptions {
  log: (message: string) => void;
  window: () => BrowserWindow | undefined;
  /** Whether Featra checks on its own (Settings > General > Check for updates automatically), read at each check. */
  automatic: () => boolean;
  /** The run, which says whether this Featra checks for updates (updater.ts): `process.env` and `process.platform`. */
  env: NodeJS.ProcessEnv;
  platform: string;
}

/**
 * The download and install: electron-updater, loaded only here, in a Featra that really installs; or the e2e fake.
 * Where Featra only says a release is out (STORY-92), electron-updater is never loaded.
 */
async function updaterFor(source: UpdateSource, mode: UpdateMode, log: (message: string) => void): Promise<Updater> {
  if (source.kind === "test") return recordingUpdater(testHooks.updates);
  if (mode === "notify") return notInstalling;
  const lib = await import("electron-updater");
  const library = () => (process.platform === "win32" ? new lib.NsisUpdater() : new lib.AppImageUpdater());
  return libraryUpdater({ library, cancellation: () => new lib.CancellationToken() }, log);
}

/**
 * Featra updating itself (STORY-89, ADR 0061), in main: the window asks for the update's state and gets each change,
 * and its Restart to update installs. Help > Check for Updates asks for a check and follows it (STORY-90). Only an
 * installed Featra checks (updater.ts); elsewhere there is never an update, and a check says Featra doesn't update
 * itself. On macOS a check only says a newer release is out (STORY-92). Quitting stops the checks. Returns whether
 * this Featra checks for updates, for Settings.
 */
export function startUpdateHost(o: HostOptions): { checksForUpdates: boolean } {
  let service: UpdateService | null = null;
  let quitting = false;
  const send = (channel: string, value: UpdateState | UpdateCheck) => {
    const w = o.window();
    if (w && !w.isDestroyed()) w.webContents.send(channel, value);
  };

  const source = updateSource({ env: o.env, packaged: app.isPackaged, platform: o.platform });
  const mode = updateMode({ env: o.env, platform: o.platform });
  const started: Promise<UpdateService | null> = source ? start(source) : Promise.resolve(null);

  ipcMain.handle(IPC.updatesState, (e): UpdateState => (fromOurWindow(e) && service ? service.state() : NO_UPDATE));
  ipcMain.on(IPC.updatesInstall, (e) => {
    if (fromOurWindow(e)) service?.install();
  });
  // A check asked for while one runs follows that one (updates.ts): its state so far, then its changes.
  // With no update source, Featra doesn't update itself; with one whose updater didn't start (logged), the check failed.
  ipcMain.handle(IPC.updatesCheck, async (e): Promise<UpdateCheck> => {
    if (!source || !fromOurWindow(e)) return UNAVAILABLE;
    const running = await started;
    if (!running) return { kind: "checkFailed" };
    void running.check();
    return running.lastCheck() ?? CHECKING;
  });

  function start(from: UpdateSource): Promise<UpdateService | null> {
    app.on("will-quit", () => {
      quitting = true;
      service?.stop();
    });
    o.log(`Updates: checking ${from.repo}`);
    return updaterFor(from, mode, o.log)
      .then((updater) => {
        if (quitting) return null;
        service = startUpdates({
          current: app.getVersion(),
          repo: from.repo,
          fetchText,
          mode,
          updater,
          every: (ms, check) => {
            const timer = setInterval(check, ms);
            return () => clearInterval(timer);
          },
          automatic: o.automatic,
          log: o.log,
          onState: (state) => send(IPC.updatesChanged, state),
          onCheck: (check) => send(IPC.updatesCheckChanged, check),
        });
        return service;
      })
      .catch((e: unknown) => {
        o.log(`Updates: couldn't start: ${e instanceof Error ? e.message : String(e)}`);
        return null;
      });
  }
  return { checksForUpdates: source !== null };
}
