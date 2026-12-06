import { app, ipcMain, net, type BrowserWindow } from "electron";
import { IPC, NO_UPDATE, type UpdateCheck, type UpdateState } from "@featra/client/bridge";
import { fromOurWindow } from "./our-window.ts";
import { testHooks } from "./test-hooks.ts";
import { libraryUpdater, recordingUpdater, updateSource, type UpdateSource } from "./updater.ts";
import { startUpdates, type Updater, type UpdateService } from "./updates.ts";

/** How long a feed read may take before the check counts as failed (and waits for the next one). */
const FEED_TIMEOUT_MS = 60_000;

/** Reads a URL through Electron's network stack, which uses the system's proxy settings. */
async function fetchText(url: string): Promise<string> {
  const res = await net.fetch(url, { signal: AbortSignal.timeout(FEED_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.text();
}

interface HostOptions {
  log: (message: string) => void;
  window: () => BrowserWindow | undefined;
  /** Whether Featra checks on its own (Settings > General > Check for updates automatically), read at each check. */
  automatic: () => boolean;
}

/** The download and install: electron-updater, loaded only here, in a Featra that really checks; or the e2e fake. */
async function updaterFor(source: UpdateSource, log: (message: string) => void): Promise<Updater> {
  if (source.kind === "test") return recordingUpdater(testHooks.updates);
  const { AppImageUpdater, NsisUpdater } = await import("electron-updater");
  return libraryUpdater(process.platform === "win32" ? new NsisUpdater() : new AppImageUpdater(), log);
}

const UNAVAILABLE: UpdateCheck = { kind: "unavailable" };

/**
 * Featra updating itself (STORY-89, ADR 0061), in main: the window asks for the update's state and gets each change,
 * and its Restart to update installs. Help > Check for Updates asks for a check and follows it (STORY-90). Only an
 * installed Featra checks (updater.ts); elsewhere there is never an update, and a check says Featra doesn't update
 * itself. Quitting stops the checks.
 */
export function startUpdateHost(o: HostOptions) {
  let service: UpdateService | null = null;
  let quitting = false;
  const send = (channel: string, value: UpdateState | UpdateCheck) => {
    const w = o.window();
    if (w && !w.isDestroyed()) w.webContents.send(channel, value);
  };

  const source = updateSource({ env: process.env, packaged: app.isPackaged, platform: process.platform });
  const started: Promise<UpdateService | null> = source ? start(source) : Promise.resolve(null);

  ipcMain.handle(IPC.updatesState, (e): UpdateState => (fromOurWindow(e) && service ? service.state() : NO_UPDATE));
  ipcMain.on(IPC.updatesInstall, (e) => {
    if (fromOurWindow(e)) service?.install();
  });
  // A check asked for while one runs follows that one (updates.ts): its state so far, then its changes.
  ipcMain.handle(IPC.updatesCheck, async (e): Promise<UpdateCheck> => {
    const running = fromOurWindow(e) ? await started : null;
    if (!running) return UNAVAILABLE;
    void running.check();
    return running.lastCheck() ?? UNAVAILABLE;
  });

  function start(from: UpdateSource): Promise<UpdateService | null> {
    app.on("will-quit", () => {
      quitting = true;
      service?.stop();
    });
    o.log(`Updates: checking ${from.repo}`);
    return updaterFor(from, o.log)
      .then((updater) => {
        if (quitting) return null;
        service = startUpdates({
          current: app.getVersion(),
          repo: from.repo,
          fetchText,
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
}
