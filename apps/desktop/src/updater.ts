import { RELEASES_SITE } from "@featra/work-format/updates";
import type { Updater, UpdateMode } from "./updates.ts";

/**
 * Where an installed Featra gets its updates (STORY-89, ADR 0061), and what downloads and installs them.
 * electron-updater does the download (with the block map, so only changed blocks come) and the install; Featra's own
 * rule picks the release (updates.ts), and the updater is pointed at that release's folder.
 */

/** The public repo's web address: its `releases.atom` feed, its releases' downloads and pages. No token is needed. */
export { RELEASES_SITE };

/** Where updates come from: GitHub, or (an e2e run only) a local feed the test serves, with the download faked. */
export type UpdateSource = { kind: "github"; repo: string } | { kind: "test"; repo: string };

export interface UpdateRun {
  env: NodeJS.ProcessEnv;
  /** `app.isPackaged`: false for a build from source and a dev run. */
  packaged: boolean;
  platform: string;
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** A loopback http address, without a trailing slash; null for anything else. */
function localFeed(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" && LOOPBACK.has(url.hostname) ? value.replace(/\/+$/, "") : null;
  } catch {
    return null;
  }
}

/**
 * Whether this run checks for updates, and where. Only an installed Featra does: a packaged app on Windows or macOS, or
 * the AppImage on Linux (an unpacked Linux build can't replace itself). Builds from source, dev runs and test runs never
 * check, except an e2e run the test points at a local feed (FEATRA_UPDATE_FEED). `updateMode` says what a check does
 * with a newer release.
 */
export function updateSource(run: UpdateRun): UpdateSource | null {
  if (run.env.FEATRA_E2E === "1") {
    const repo = localFeed(run.env.FEATRA_UPDATE_FEED);
    return repo ? { kind: "test", repo } : null;
  }
  if (!run.packaged) return null;
  if (run.platform === "win32" || run.platform === "darwin" || (run.platform === "linux" && !!run.env.APPIMAGE)) {
    return { kind: "github", repo: RELEASES_SITE };
  }
  return null;
}

const MODES: readonly string[] = ["install", "notify"] satisfies UpdateMode[];
const isMode = (value: string | undefined): value is UpdateMode => value !== undefined && MODES.includes(value);

/**
 * How this run takes a newer release (STORY-92, ADR 0061): the one place the platform decides it. Windows and Linux
 * install it; macOS only says it is out, as an unsigned Mac app can't replace itself. Once the Mac app is signed,
 * macOS self-installing is this rule saying "install" (with the Mac update files published and electron-updater's Mac
 * updater in update-host.ts), with no new UI. An e2e run may set it (FEATRA_UPDATE_MODE), so each OS runs each journey.
 */
export function updateMode(run: Pick<UpdateRun, "env" | "platform">): UpdateMode {
  const forced = run.env.FEATRA_UPDATE_MODE;
  if (run.env.FEATRA_E2E === "1" && isMode(forced)) return forced;
  return run.platform === "darwin" ? "notify" : "install";
}

/** The Updater where Featra only says a release is out (STORY-92): it never downloads or installs anything. */
export const notInstalling: Updater = {
  download: (release) => Promise.reject(new Error(`Featra ${release.version} is only announced here, not downloaded`)),
  install: () => {},
};

/** The part of electron-updater's updaters Featra uses; `Token` is its CancellationToken. */
export interface UpdaterLibrary<Token extends Cancellable = Cancellable> {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  logger: { info: (m?: unknown) => void; warn: (m?: unknown) => void; error: (m?: unknown) => void } | null;
  setFeedURL: (options: string | { provider: "generic"; url: string; useMultipleRangeRequest?: boolean }) => void;
  checkForUpdates: () => Promise<{ isUpdateAvailable: boolean; updateInfo: { version: string } } | null>;
  downloadUpdate: (cancellationToken?: Token) => Promise<unknown>;
  quitAndInstall: (isSilent?: boolean, isForceRunAfter?: boolean) => void;
  on: {
    (event: "error", listener: (e: Error) => void): unknown;
    (event: "download-progress", listener: (info: { percent: number }) => void): unknown;
  };
}

/** electron-updater's CancellationToken, as Featra uses it. */
export interface Cancellable {
  cancel: () => void;
}

/** How electron-updater's parts are made: an updater for this platform, and a token that cancels its download. */
export interface UpdaterParts<Token extends Cancellable = Cancellable> {
  library: () => UpdaterLibrary<Token>;
  cancellation: () => Token;
}

/**
 * The Updater over electron-updater: it downloads only when told, never installs on quit, and installs silently, then
 * reopens Featra, on the user's Restart to update. A download the check gives up on (BUG-57) is cancelled, and the next
 * one uses a new electron-updater updater, since the old one would join its own stuck request rather than start anew.
 */
export function libraryUpdater<Token extends Cancellable>(
  parts: UpdaterParts<Token>,
  log: (message: string) => void,
): Updater {
  const line = (m?: unknown) => log(`Updater: ${String(m)}`);
  // The download under way hears its progress (STORY-90); there is only ever one (updates.ts).
  let progress: ((percent: number) => void) | null = null;
  const make = () => {
    const lib = parts.library();
    lib.autoDownload = false;
    lib.autoInstallOnAppQuit = false;
    lib.logger = { info: line, warn: line, error: line };
    // Its failures also reach Featra as rejected promises; without a listener the emitted error would throw.
    lib.on("error", (e) => log(`Updater error: ${e.message}`));
    lib.on("download-progress", (info) => {
      if (lib === current) progress?.(info.percent);
    });
    return lib;
  };
  let current = make();
  return {
    async download(release, folder, onProgress, signal) {
      // A check that already gave up asks nothing of electron-updater.
      signal?.throwIfAborted();
      const lib = current;
      const token = parts.cancellation();
      const drop = () => {
        token.cancel();
        if (lib !== current) return;
        log("Update: dropped a stalled download");
        current = make();
      };
      signal?.addEventListener("abort", drop, { once: true });
      try {
        // GitHub's release downloads redirect to storage that serves one range per request, not several at once.
        lib.setFeedURL({ provider: "generic", url: folder, useMultipleRangeRequest: false });
        const found = await lib.checkForUpdates();
        signal?.throwIfAborted();
        if (!found?.isUpdateAvailable) {
          throw new Error(`${folder} doesn't offer Featra ${release.version} to this install`);
        }
        if (found.updateInfo.version !== release.version) {
          throw new Error(`${folder} offers Featra ${found.updateInfo.version}, not ${release.version}`);
        }
        progress = onProgress ?? null;
        await lib.downloadUpdate(token);
      } finally {
        signal?.removeEventListener("abort", drop);
        if (lib === current) progress = null;
      }
    },
    install: () => current.quitAndInstall(true, true),
  };
}

/** What an e2e run's faked download and install record (`featraTest.updates`). */
export interface UpdateRecord {
  downloaded: string[];
  installs: number;
}

/** The e2e run's Updater: the download is recorded, not made, and the install is recorded instead of quitting. */
export function recordingUpdater(record: UpdateRecord): Updater {
  return {
    download: async (_release, folder) => void record.downloaded.push(folder),
    install: () => void (record.installs += 1),
  };
}
