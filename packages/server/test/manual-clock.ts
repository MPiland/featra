/** The server's clock and timers moved by hand, so a test about a wait never sleeps. */
import type { Timers } from "../src/inbox.ts";

export const START = Date.parse("2026-11-09T10:00:00.000Z");
export const MINUTE = 60_000;

export function manualClock(start = START) {
  let time = start;
  // While stepping, each read of the clock moves it on a millisecond, as a real clock does while code runs.
  let stepping = false;
  let nextId = 1;
  const pending = new Map<number, { at: number; run: () => void }>();
  const timers: Timers = {
    set(run, ms) {
      const id = nextId++;
      pending.set(id, { at: time + ms, run });
      return id;
    },
    clear: (timer) => void pending.delete(timer as number),
  };
  const read = () => {
    const at = time;
    if (stepping) time += 1;
    return at;
  };
  /** Runs `work` with the clock moving on a millisecond after each read. */
  const whileStepping = (work: () => void) => {
    stepping = true;
    try {
      work();
    } finally {
      stepping = false;
    }
  };
  return {
    now: () => new Date(read()),
    timers,
    /** Moves the clock on by `ms`, running each timer that falls due on the way at its own moment. */
    advance(ms: number) {
      const target = time + ms;
      for (;;) {
        const due = [...pending.entries()].filter(([, t]) => t.at <= target).toSorted((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        pending.delete(due[0]);
        time = Math.max(time, due[1].at);
        due[1].run();
      }
      time = target;
    },
    /** Sets the clock to `at` without running any timer. */
    set: (at: number) => void (time = at),
    whileStepping,
    /**
     * Runs the next timer `early` ms before its moment, as Node may, with the clock stepping while it runs. Returns
     * false when no timer is set.
     */
    runNext(early = 0) {
      const next = [...pending.entries()].toSorted((a, b) => a[1].at - b[1].at)[0];
      if (!next) return false;
      pending.delete(next[0]);
      time = Math.max(time, next[1].at - early);
      whileStepping(next[1].run);
      return true;
    },
    /** How many timers are set. */
    timersSet: () => pending.size,
  };
}
