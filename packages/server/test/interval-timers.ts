/**
 * A Featra's timers on the PR interval, moved by hand (PR #140): firing them is the interval passing. A PR poller's
 * timer returns its read, so `passes` waits for exactly the reads that interval started. Waiting for the next timer to
 * be set instead raced on a loaded runner: another poller could set one first, while the read was still running.
 */

/** Anything at or past a minute is a PR interval; shorter timers (focus settling) are left alone. */
const INTERVAL_MS = 60_000;

type Until = (check: () => boolean | Promise<boolean>) => Promise<unknown>;

/** `armed`: how many pollers wait on the interval before it passes, once each has finished the read it started with. */
export function intervalTimers(until: Until, armed = 1) {
  const timers = new Map<number, { run: () => unknown; ms: number }>();
  let next = 1;
  const intervals = () => [...timers].filter(([, t]) => t.ms >= INTERVAL_MS);
  return {
    prTimers: {
      set: (run: () => unknown, ms: number) => {
        const id = next++;
        timers.set(id, { run, ms });
        return id;
      },
      clear: (id: unknown) => void timers.delete(id as number),
    },
    /** The interval passes, and every read it starts finishes. */
    passes: async () => {
      await until(() => intervals().length >= armed);
      const reads = intervals().map(([id, t]) => {
        timers.delete(id);
        return t.run();
      });
      await Promise.all(reads);
    },
  };
}
