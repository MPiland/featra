/**
 * Timing lines for the host's log (BUG-46): a page request answered slowly, a slow work scan, and a stretch when the
 * server's event loop was blocked. The desktop app's main process uses them too (BUG-83): its own stalls, and the OS
 * calls that set the badge and the tray icon. They say where a late answer waited, on a machine where nobody can
 * attach a profiler (a CI runner), and they name methods only, never params.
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

/** Runs `work` now, and logs `what` with its time when it took `SLOW_MS` or more. */
export function timedSync<T>(
  log: (message: string) => void,
  what: string,
  work: () => T,
  now: () => number = performance.now.bind(performance),
): T {
  const start = now();
  try {
    return work();
  } finally {
    logIfSlow(log, what, now() - start);
  }
}

export interface StallWatch {
  /** Stops the checks; nothing is logged after it. */
  stop: () => void;
  /** The computer is going to sleep: no check is logged until it wakes, the overdue one included. */
  suspended: () => void;
  /** The computer has just woken: the next check's lateness may be the sleep, not a stall, so it is skipped too. */
  resumed: () => void;
}

/**
 * What a stall line can add (BUG-50): the process's CPU time so far, in ms, and the wall clock. With them the line says
 * how much CPU the process used in the check's window (from the last on-time check to the late one: the stall plus one
 * `STALL_EVERY_MS`), so a stall spent in its own work (CPU about the window's length) is told apart from one spent
 * waiting or not scheduled at all (CPU near none). The CPU counts all the process's threads (libuv's pool, the garbage
 * collector, Electron's other main-process threads), so it can exceed the window. The window's start, the last on-time
 * check, is in UTC, so stalls in the app and the server line up although the app stamps the server's lines when they
 * reach it.
 */
export interface StallMeasure {
  cpuMs: () => number;
  wallMs: () => number;
}

/** The running process's own CPU time and the wall clock. */
export const processMeasure: StallMeasure = {
  cpuMs: () => {
    const { user, system } = process.cpuUsage();
    return (user + system) / 1000;
  },
  wallMs: () => Date.now(),
};

/** " (CPU 12 ms of it, from 10:00:00.250 UTC)": `cpu` used in the check's window, `span` ms that ended at `wall`. */
const stallDetail = (cpu: number, wall: number, span: number) =>
  ` (CPU ${Math.round(cpu)} ms of it, from ${new Date(wall - span).toISOString().slice(11, 23)} UTC)`;

/**
 * Logs each time the event loop was blocked `STALL_MS` or more, naming the process watched (`who`: the server, or the
 * desktop app's own main process, BUG-83), with the CPU it used in the check's window and the window's start when given
 * a `measure` (BUG-50); the timer never keeps the process alive.
 */
export function watchStalls(
  log: (message: string) => void,
  {
    now = performance.now.bind(performance),
    who = "server",
    measure,
  }: { now?: () => number; who?: string; measure?: StallMeasure } = {},
): StallWatch {
  let last = now();
  let lastCpu = measure?.cpuMs() ?? 0;
  // On waking, the overdue check and the wake event can come in either order, so both are covered.
  let asleep = false;
  let skip = false;
  const timer = setInterval(() => {
    const at = now();
    const cpu = measure?.cpuMs() ?? 0;
    const late = Math.round(at - last - STALL_EVERY_MS);
    if (late >= STALL_MS && !asleep && !skip) {
      const detail = measure ? stallDetail(cpu - lastCpu, measure.wallMs(), at - last) : "";
      log(`The ${who} was blocked for ${late} ms${detail}`);
    }
    skip = false;
    last = at;
    lastCpu = cpu;
  }, STALL_EVERY_MS);
  timer.unref();
  return {
    stop: () => clearInterval(timer),
    suspended: () => void (asleep = true),
    resumed: () => {
      asleep = false;
      skip = true;
    },
  };
}
