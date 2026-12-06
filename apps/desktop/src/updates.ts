import type { UpdateCheck, UpdateState } from "@featra/client/bridge";
import { feedReleases, pickUpdate, type Release } from "@featra/work-format/updates";

/**
 * Featra updating itself (STORY-89, ADR 0061). An installed Featra checks at startup and then every few hours: it reads
 * the public repo's release feed, picks the newest release the maturity rule offers it, downloads that in the
 * background, and then says the update is ready. It never restarts on its own; only `install` (the title bar's Restart
 * to update) does. A failed check or download is logged and tried again at the next check.
 *
 * Help > Check for Updates checks now, whatever the setting, and follows how the check goes (`onCheck`); with "Check
 * for updates automatically" off, that is the only check (STORY-90). There is only ever one check: one asked for while
 * another runs follows the running one.
 */

/** How often an installed Featra checks again, after the check at startup. */
export const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

/** What fetches and installs a release: electron-updater in the app (updater.ts). */
export interface Updater {
  /**
   * Downloads the release whose update files are in `folder` (a URL ending in /), calling `progress` (if given) with the
   * percent done as it goes; rejects when it can't.
   */
  download: (release: Release, folder: string, progress?: (percent: number) => void) => Promise<void>;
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
  /** Whether Featra checks on its own, at startup and on the schedule: the app setting, read at each. */
  automatic: () => boolean;
  log: (message: string) => void;
  /** Called with each new state, for the window. */
  onState: (state: UpdateState) => void;
  /** Called as a check goes, for Help > Check for Updates. */
  onCheck: (check: UpdateCheck) => void;
}

export interface UpdateService {
  state: () => UpdateState;
  /** How the latest check went or is going; null before the first. */
  lastCheck: () => UpdateCheck | null;
  /** One check: the feed, the pick, the download; or the one already running. Never rejects; a failure is logged. */
  check: () => Promise<void>;
  install: () => void;
  stop: () => void;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A download's percent, whole and between 0 and 100. */
const wholePercent = (p: number) => (Number.isFinite(p) ? Math.min(100, Math.max(0, Math.floor(p))) : 0);

/** Checks now, then every CHECK_EVERY_MS, until stopped; each only while `automatic` says so. */
export function startUpdates(o: UpdateServiceOptions): UpdateService {
  let state: UpdateState = { kind: "none" };
  let last: UpdateCheck | null = null;
  let checking: Promise<void> | null = null;

  const report = (next: UpdateCheck) => {
    last = next;
    o.onCheck(next);
  };

  async function run() {
    report({ kind: "checking" });
    let release: Release | null;
    try {
      release = pickUpdate(o.current, feedReleases(await o.fetchText(`${o.repo}/releases.atom`)));
    } catch (e) {
      report({ kind: "checkFailed" });
      throw e;
    }
    if (state.kind === "ready" && (!release || state.version === release.version)) {
      report({ kind: "ready", version: state.version });
      return;
    }
    if (!release) {
      report({ kind: "upToDate" });
      return;
    }
    const { version } = release;
    o.log(`Update: downloading Featra ${version}`);
    report({ kind: "downloading", version, percent: 0 });
    const progress = (p: number) => {
      const percent = wholePercent(p);
      if (last?.kind === "downloading" && percent !== last.percent) report({ kind: "downloading", version, percent });
    };
    try {
      await o.updater.download(release, `${o.repo}/releases/download/${encodeURIComponent(release.tag)}/`, progress);
    } catch (e) {
      // electron-updater deletes the installer it had when a newer download fails, so an earlier ready is gone too.
      if (state.kind !== "none") {
        state = { kind: "none" };
        o.onState(state);
      }
      report({ kind: "downloadFailed", version });
      throw e;
    }
    state = { kind: "ready", version };
    o.log(`Update: Featra ${version} is ready`);
    o.onState(state);
    report({ kind: "ready", version });
  }

  const check = () => {
    // A check still running (a slow download) is the one this tick, or the user, would make.
    checking ??= run()
      .catch((e: unknown) => o.log(`Update check failed: ${message(e)}`))
      .finally(() => {
        checking = null;
      });
    return checking;
  };

  const automatically = () => {
    if (o.automatic()) void check();
  };
  if (!o.automatic()) o.log("Updates: automatic checks are off");
  automatically();
  const stop = o.every(CHECK_EVERY_MS, automatically);
  return {
    state: () => state,
    lastCheck: () => last,
    check,
    install() {
      if (state.kind !== "ready") return;
      o.log(`Update: restarting to install Featra ${state.version}`);
      o.updater.install();
    },
    stop,
  };
}
