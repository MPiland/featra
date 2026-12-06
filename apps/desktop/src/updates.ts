import { CHECKING, NO_UPDATE, wholePercent, type UpdateCheck, type UpdateState } from "@featra/client/bridge";
import { feedReleases, pickUpdate, releasePage, type Release } from "@featra/work-format/updates";
import { after, bounded, UPDATE_TIMEOUTS, type After, type UpdateTimeouts } from "./update-deadline.ts";

/**
 * Featra updating itself (STORY-89, ADR 0061). An installed Featra checks at startup and then every few hours: it reads
 * the public repo's release feed, picks the newest release the maturity rule offers it, downloads that in the
 * background, and then says the update is ready. It never restarts on its own; only `install` (the title bar's Restart
 * to update) does. A failed check or download is logged and tried again at the next check.
 *
 * Help > Check for Updates checks now, whatever the setting, and follows how the check goes (`onCheck`); with "Check
 * for updates automatically" off, that is the only check (STORY-90). There is only ever one check: one asked for while
 * another runs follows the running one. A check whose feed or download doesn't answer in time (update-deadline.ts) fails,
 * and its request is dropped, so the next check starts fresh (BUG-57). Every check's outcome is logged.
 *
 * How a newer release is taken is the service's `mode` (updater.ts's `updateMode` picks it): installed, or, where Featra
 * can't install it (macOS until it is signed), only said to be out, with its page, downloading nothing (STORY-92).
 */

/** Install a newer release (download it, then Restart to update), or only say it is out (STORY-92). */
export type UpdateMode = "install" | "notify";

/** How often an installed Featra checks again, after the check at startup. */
export const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

/** What fetches and installs a release: electron-updater in the app (updater.ts). */
export interface Updater {
  /**
   * Downloads the release whose update files are in `folder` (a URL ending in /), calling `progress` (if given) with the
   * percent done as it goes; rejects when it can't, or when `signal` aborts.
   */
  download: (
    release: Release,
    folder: string,
    progress?: (percent: number) => void,
    signal?: AbortSignal,
  ) => Promise<void>;
  /** Quits, installs the downloaded release, and reopens Featra on it. */
  install: () => void;
}

export interface UpdateServiceOptions {
  /** The running version (`app.getVersion()`). */
  current: string;
  /** The repo's web address, where `releases.atom` and `releases/download/<tag>/` are. */
  repo: string;
  /** Reads a URL's text; rejects on a network error, a status that isn't OK, or when `signal` aborts. */
  fetchText: (url: string, signal: AbortSignal) => Promise<string>;
  /** How a newer release is taken; in "notify" the updater is never asked for anything. */
  mode: UpdateMode;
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
  /** How long the feed and the download may go unanswered; UPDATE_TIMEOUTS unless a test says otherwise. */
  timeouts?: UpdateTimeouts;
  /** The clock the waits run on; the real one unless a test fakes it. */
  after?: After;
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
const seconds = (ms: number) => `${Math.round(ms / 1000)} s`;

/** Checks now, then every CHECK_EVERY_MS, until stopped; each only while `automatic` says so. */
export function startUpdates(o: UpdateServiceOptions): UpdateService {
  let state: UpdateState = { kind: "none" };
  let last: UpdateCheck | null = null;
  let checking: Promise<void> | null = null;
  const { feedMs, downloadStallMs } = o.timeouts ?? UPDATE_TIMEOUTS;
  const clock = o.after ?? after;

  const report = (next: UpdateCheck) => {
    last = next;
    o.onCheck(next);
  };

  /** The release to take, from the feed; rejects when the feed fails or doesn't answer in time. */
  async function latest(): Promise<Release | null> {
    const feed = `${o.repo}/releases.atom`;
    const why = `${feed} didn't answer in ${seconds(feedMs)}`;
    const text = await bounded(clock, feedMs, why, (signal) => o.fetchText(feed, signal));
    return pickUpdate(o.current, feedReleases(text));
  }

  const setState = (next: UpdateState) => {
    state = next;
    o.onState(state);
  };

  const upToDate = () => {
    o.log("Update: Featra is up to date");
    report({ kind: "upToDate" });
  };

  /** Says the release is out, with its page; the window hears only a change of release or of its page. */
  function announce(release: Release | null) {
    if (!release) {
      if (state.kind !== "none") setState(NO_UPDATE);
      return upToDate();
    }
    const { version } = release;
    const out = { kind: "available", version, page: releasePage(release.tag) } as const;
    if (state.kind !== "available" || state.version !== version || state.page !== out.page) setState(out);
    o.log(`Update: Featra ${version} is out`);
    report(out);
  }

  async function run() {
    report(CHECKING);
    const release = await latest().catch((e: unknown) => {
      report({ kind: "checkFailed" });
      throw e;
    });
    if (o.mode === "notify") return announce(release);
    if (state.kind === "ready" && (!release || state.version === release.version)) {
      o.log(`Update: Featra ${state.version} is still ready`);
      report({ kind: "ready", version: state.version });
      return;
    }
    if (!release) return upToDate();
    const { version } = release;
    o.log(`Update: downloading Featra ${version}`);
    report({ kind: "downloading", version, percent: 0 });
    const folder = `${o.repo}/releases/download/${encodeURIComponent(release.tag)}/`;
    try {
      const stalled = `the download of Featra ${version} stopped for ${seconds(downloadStallMs)}`;
      await bounded(clock, downloadStallMs, stalled, (signal, alive) => {
        const progress = (p: number) => {
          if (signal.aborted) return;
          alive();
          const percent = wholePercent(p);
          if (last?.kind === "downloading" && percent !== last.percent)
            report({ kind: "downloading", version, percent });
        };
        return o.updater.download(release, folder, progress, signal);
      });
    } catch (e) {
      // electron-updater deletes the installer it had when a newer download fails, so an earlier ready is gone too.
      if (state.kind !== "none") setState(NO_UPDATE);
      report({ kind: "downloadFailed", version });
      throw e;
    }
    o.log(`Update: Featra ${version} is ready`);
    setState({ kind: "ready", version });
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
