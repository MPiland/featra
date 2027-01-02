/** STORY-26: the server's timers, with the wait between two reads of the changes in the test's hands. */
import { systemTimers, type Timers } from "../src/inbox.ts";
import { until } from "./until.ts";

/** The real timers, but for the next read of the changes, which the test starts itself. */
export function heldTimers() {
  const real = systemTimers();
  const waits: { run: () => unknown; ms: number }[] = [];
  const timers: Timers = {
    set(run, ms, what) {
      if (what !== "changes") return real.set(run, ms, what);
      const wait = { run, ms };
      waits.push(wait);
      return wait;
    },
    clear(timer) {
      const at = waits.findIndex((w) => w === timer);
      if (at >= 0) waits.splice(at, 1);
      else real.clear(timer);
    },
  };
  return {
    timers,
    waits,
    /** Reads again, as when the wait is over. */
    async tick() {
      await until(() => waits.length > 0);
      await waits.shift()?.run();
    },
  };
}
