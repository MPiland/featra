/**
 * A Featra's timers on the PR interval, moved by hand (PR #140): the interval passing is the bug checks' own timer
 * firing, and `passes` waits for exactly the read it starts. Counting timers set, or timers armed, raced on a loaded
 * runner: another poller's timers could meet the count while the bug checks' read was still running.
 */
import { BUG_CHECKS_READS } from "../src/bug-checks.ts";

type Until = (check: () => boolean | Promise<boolean>) => Promise<unknown>;

/** The interval of the poller that names its timers `what` (the bug checks' by default). */
export function intervalTimers(until: Until, what: string = BUG_CHECKS_READS) {
  const timers = new Map<number, { run: () => unknown; what: string | undefined }>();
  let next = 1;
  const own = () => [...timers].find(([, t]) => t.what === what);
  return {
    prTimers: {
      set: (run: () => unknown, _ms: number, named?: string) => {
        const id = next++;
        timers.set(id, { run, what: named });
        return id;
      },
      clear: (id: unknown) => void timers.delete(id as number),
    },
    /** Whether the poller waits on the interval now: it stops once nothing is left for it to read. */
    armed: () => own() !== undefined,
    /**
     * The interval passes once the poller has finished the read in progress (its timer is set only then), and the read
     * it starts finishes.
     */
    passes: async () => {
      await until(() => own() !== undefined);
      const [id, timer] = own() ?? [];
      if (id === undefined || !timer) throw new Error(`${what}' timer is gone.`);
      timers.delete(id);
      await timer.run();
    },
  };
}
