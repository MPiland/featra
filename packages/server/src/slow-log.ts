/**
 * Timing lines for the host's log (BUG-46): a page request answered slowly, a slow work scan, and a stretch when the
 * server's event loop was blocked. They say where a late answer waited, on a machine where nobody can attach a
 * profiler (a CI runner), and they name methods only, never params.
 */

/** An answer or scan slower than this is logged. */
export const SLOW_MS = 1000;
/** The event loop is checked this often (four times a second keeps an idle app idle), and a check this late is logged. */
export const STALL_EVERY_MS = 250;
export const STALL_MS = 500;

/** Runs `work`, and logs `what` with its time when it took `SLOW_MS` or more, whether it succeeded or failed. */
export async function timed<T>(
  log: (message: string) => void,
  what: string,
  work: () => Promise<T>,
  now: () => number = performance.now.bind(performance),
): Promise<T> {
  const start = now();
  try {
    return await work();
  } finally {
    logIfSlow(log, what, now() - start);
  }
}

/** Logs `what` with its time `ms` when that is `SLOW_MS` or more. */
export function logIfSlow(log: (message: string) => void, what: string, ms: number) {
  const rounded = Math.round(ms);
  if (rounded >= SLOW_MS) log(slowLine(what, rounded));
}

/** The line `logIfSlow` writes for `what` taking `ms`. */
export const slowLine = (what: string, ms: number) => `${what} took ${ms} ms`;

/** Whether `message` is a line `logIfSlow` wrote for `what`, at any time (BUG-82). */
export function isSlowLine(message: string, what: string): boolean {
  const ms = Number(/(\d+) ms$/.exec(message)?.[1]);
  return ms >= SLOW_MS && message === slowLine(what, ms);
}

/** Logs each time the event loop was blocked `STALL_MS` or more; the timer never keeps the process alive. */
export function watchStalls(
  log: (message: string) => void,
  now: () => number = performance.now.bind(performance),
): () => void {
  let last = now();
  const timer = setInterval(() => {
    const at = now();
    const late = Math.round(at - last - STALL_EVERY_MS);
    if (late >= STALL_MS) log(`The server was blocked for ${late} ms`);
    last = at;
  }, STALL_EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
