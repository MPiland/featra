/**
 * How long an update check waits on the network before it gives up (BUG-57, ADR 0061). Without a bound, a releases
 * feed or a download that never answers kept Help > Check for Updates on "Checking for updates…" for good, and every
 * later check joined the stuck one.
 */
export interface UpdateTimeouts {
  /** The releases feed read, from the request to the last byte. */
  feedMs: number;
  /** The download, from its start or its latest progress: a download that keeps moving may take as long as it needs. */
  downloadStallMs: number;
}

/**
 * The feed is one small file (releases.atom, about 20 KB) that GitHub answers in well under a second. It gets 60 s, not
 * less (BUG-58): it is read with the system's proxy settings, and Chromium waits about 30 s on a proxy script that never
 * answers before it connects directly, so a shorter limit would fail every check behind such a script. The installer is
 * about 125 MB, which takes minutes on a slow link, so the download is bounded by how long it goes without progress,
 * not by its length: 60 s, electron-updater's own idle limit for its Node requests (builder-util-runtime), which its
 * requests over Electron's network stack don't get.
 */
export const UPDATE_TIMEOUTS: UpdateTimeouts = { feedMs: 60_000, downloadStallMs: 60_000 };

/** Calls `fire` once `ms` pass; returns the cancel. Unit tests pass a fake clock. */
export type After = (ms: number, fire: () => void) => () => void;

const nothing = () => {};

/** The real clock. */
export const after: After = (ms, fire) => {
  const timer = setTimeout(fire, ms);
  return () => clearTimeout(timer);
};

/**
 * Runs `work`, failing with `why` once `ms` pass without it finishing or calling `alive`, which starts the wait over.
 * Giving up aborts `work`'s signal, so the request it made is dropped and the next check starts fresh.
 */
export function bounded<T>(
  clock: After,
  ms: number,
  why: string,
  work: (signal: AbortSignal, alive: () => void) => Promise<T>,
): Promise<T> {
  const abort = new AbortController();
  let cancel = nothing;
  let settled = false;
  return new Promise<T>((resolve, reject) => {
    const alive = () => {
      if (settled) return;
      cancel();
      cancel = clock(ms, () => {
        const reason = new Error(why);
        abort.abort(reason);
        reject(reason);
      });
    };
    alive();
    work(abort.signal, alive).then(resolve, reject);
  }).finally(() => {
    settled = true;
    cancel();
  });
}
