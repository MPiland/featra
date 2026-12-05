import type { UpdateState } from "@featra/client/bridge";
import { feedReleases, pickUpdate, type Release } from "@featra/work-format/updates";

/**
 * Featra updating itself (STORY-89, ADR 0061). An installed Featra checks at startup and then every few hours: it reads
 * the public repo's release feed, picks the newest release the maturity rule offers it, downloads that in the
 * background, and then says the update is ready. It never restarts on its own; only `install` (the title bar's Restart
 * to update) does. A failed check or download is logged and tried again at the next check, with no dialog.
 */

/** How often an installed Featra checks again, after the check at startup. */
export const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

/** What fetches and installs a release: electron-updater in the app (updater.ts). */
export interface Updater {
  /** Downloads the release whose update files are in `folder` (a URL ending in /); rejects when it can't. */
  download: (release: Release, folder: string) => Promise<void>;
  /** Quits, installs the downloaded release, and reopens Featra on it. */
  install: () => void;
}

export interface UpdateServiceOptions {
  /** The running version (`app.getVersion()`). */
  current: string;
  /** The repo's web address, where `releases.atom` and `releases/download/<tag>/` are. */
  repo: string;
  /** Reads a URL's text; rejects on a network error or a status that isn't OK. */
  fetchText: (url: string) => Promise<string>;
  updater: Updater;
  /** Runs `check` every `ms`; returns the stop. */
  every: (ms: number, check: () => void) => () => void;
  log: (message: string) => void;
  /** Called with each new state, for the window. */
  onState: (state: UpdateState) => void;
}

export interface UpdateService {
  state: () => UpdateState;
  /** One check: the feed, the pick, the download. Never rejects; a failure is logged. */
  check: () => Promise<void>;
  install: () => void;
  stop: () => void;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Checks now, then every CHECK_EVERY_MS, until stopped. */
export function startUpdates(o: UpdateServiceOptions): UpdateService {
  let state: UpdateState = { kind: "none" };
  let checking: Promise<void> | null = null;

  async function run() {
    const atom = await o.fetchText(`${o.repo}/releases.atom`);
    const release = pickUpdate(o.current, feedReleases(atom));
    if (!release) return;
    if (state.kind === "ready" && state.version === release.version) return;
    o.log(`Update: downloading Featra ${release.version}`);
    try {
      await o.updater.download(release, `${o.repo}/releases/download/${encodeURIComponent(release.tag)}/`);
    } catch (e) {
      // electron-updater deletes the installer it had when a newer download fails, so an earlier ready is gone too.
      if (state.kind !== "none") {
        state = { kind: "none" };
        o.onState(state);
      }
      throw e;
    }
    state = { kind: "ready", version: release.version };
    o.log(`Update: Featra ${release.version} is ready`);
    o.onState(state);
  }

  const check = () => {
    // A check still running (a slow download) is the one this tick would make.
    checking ??= run()
      .catch((e: unknown) => o.log(`Update check failed: ${message(e)}`))
      .finally(() => {
        checking = null;
      });
    return checking;
  };

  void check();
  const stop = o.every(CHECK_EVERY_MS, () => void check());
  return {
    state: () => state,
    check,
    install() {
      if (state.kind !== "ready") return;
      o.log(`Update: restarting to install Featra ${state.version}`);
      o.updater.install();
    },
    stop,
  };
}
