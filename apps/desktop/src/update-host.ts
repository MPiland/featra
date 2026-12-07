import { app, ipcMain, session, type BrowserWindow } from "electron";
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
 * The session the releases feed is read through (BUG-58, ADR 0061): its own, in memory and uncached, with the proxy
 * settings Chromium gives a session nothing has set (the command line's proxy switches, else the system's). The
 * default session connects directly (BUG-40, ADR 0046), so behind a proxy a read through it never reached GitHub.
 * electron-updater's download goes through its own session (partition "electron-updater"), which keeps them too.
 */
export const UPDATES_PARTITION = "featra-updates";

/**
 * Reads a URL through the updates session, made at the first read. With automatic checks on, that read runs as Featra
 * starts, so the session may look up the proxy settings (WPAD, a proxy script) at launch; it is a network context of its
 * own, and the window's and the default sessions stay direct, so the window and the local server never wait on it
 * (BUG-40, `update-startup-proxy.spec.ts`). A run with no update source never makes it. The update service bounds the
 * wait and aborts `signal` when it gives up (update-deadline.ts).
 */
async function fetchText(url: string, signal: AbortSignal): Promise<string> {
  const res = await session.fromPartition(UPDATES_PARTITION, { cache: false }).fetch(url, { signal });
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
