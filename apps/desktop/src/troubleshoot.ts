/**
 * Help > Troubleshooting's restart actions. Free of Electron imports: main.ts hands in Electron's session and its
 * relaunch-and-quit, and tests hand in fakes of those. The window's session is in memory, so a restart clears it;
 * these actions clear what older versions left in the default session (BUG-40, ADR 0046).
 */
import type { Log } from "./log.ts";

export interface TroubleshootDeps {
  /** Electron's `session.defaultSession`. */
  session: { clearCache: () => Promise<void>; clearStorageData: () => Promise<void> };
  /** Featra's own state files (window chrome, app state). */
  stores: readonly { remove: () => Promise<void> }[];
  log: Log;
  /**
   * Stops what logs on its own (the app's stall watcher, BUG-83), so the restart line is followed only by "Quitting",
   * even while main waits on the log's write. It is final: the watcher stays off for the rest of this run.
   */
  quiet: () => void;
  /** Starts a new instance and quits this one for real. */
  restart: () => void;
}

async function logAndRestart(d: TroubleshootDeps, line: string): Promise<void> {
  d.quiet();
  d.log.info(line);
  await d.log.flush();
  d.restart();
}

/** Clear Cache and Restart: Chromium's HTTP cache only; stored settings stay. */
export async function clearCacheAndRestart(d: TroubleshootDeps): Promise<void> {
  await d.session.clearCache();
  await logAndRestart(d, "Cache cleared; restarting");
}

/** Reset App Data…: web storage, cache and Featra's state files go; the logs stay for troubleshooting. */
export async function resetAppData(d: TroubleshootDeps): Promise<void> {
  await d.session.clearStorageData();
  await d.session.clearCache();
  await Promise.all(d.stores.map((s) => s.remove()));
  await logAndRestart(d, "App data reset; restarting");
}
