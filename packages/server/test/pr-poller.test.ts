/**
 * A PR poller's interval timer, as a clock moved by hand sees it (PR #140): named for what the poller reads, and
 * returning the read it starts, so a test waits for exactly that poller's read and no other's.
 */
import { describe, expect, it } from "vitest";
import { createPrPoller } from "../src/pr-poller.ts";

function namedTimers() {
  const set: { run: () => unknown; ms: number; what?: string }[] = [];
  return {
    set,
    timers: {
      set: (run: () => unknown, ms: number, what?: string) => set.push({ run, ms, what }),
      clear: () => {},
    },
  };
}

/** A read that finishes only when the test says so. */
function heldRead() {
  const waiting: (() => void)[] = [];
  let reads = 0;
  const refresh = () => {
    reads++;
    return new Promise<void>((resolve) => waiting.push(resolve));
  };
  return { refresh, finish: () => waiting.shift()?.(), reads: () => reads };
}

describe("a PR poller's interval timer", () => {
  it("is named for what the poller reads, and set only once the read in progress is done", async () => {
    const { set, timers } = namedTimers();
    const read = heldRead();
    const poller = createPrPoller({
      timers,
      refresh: read.refresh,
      minutes: () => 3,
      log: () => {},
      what: "Bug checks",
    });
    poller.start("/p");
    expect(read.reads()).toBe(1);
    expect(set).toEqual([]);
    read.finish();
    await poller.idle();
    expect(set).toMatchObject([{ ms: 3 * 60_000, what: "Bug checks" }]);
  });

  it("returns the read it starts, which settles only when that read does", async () => {
    const { set, timers } = namedTimers();
    const read = heldRead();
    const poller = createPrPoller({
      timers,
      refresh: read.refresh,
      minutes: () => 2,
      log: () => {},
      what: "Bug checks",
    });
    poller.start("/p");
    read.finish();
    await poller.idle();
    let settled = false;
    const fired = Promise.resolve(set[0]?.run()).then(() => (settled = true));
    expect(read.reads()).toBe(2);
    await Promise.resolve();
    expect(settled).toBe(false);
    read.finish();
    await fired;
    expect(settled).toBe(true);
  });

  it("comes sooner after a read GitHub didn't answer, later each time, and never past the interval (BUG-88)", async () => {
    const { set, timers } = namedTimers();
    const answers: ("unread" | undefined)[] = ["unread", "unread", "unread", "unread", undefined, "unread"];
    const poller = createPrPoller({
      timers,
      refresh: async () => answers.shift(),
      minutes: () => 1,
      log: () => {},
      what: "Feature checks",
    });
    poller.start("/p");
    await poller.idle();
    while (answers.length > 0) await set.at(-1)!.run();
    expect(set.map((s) => s.ms / 1000)).toEqual([15, 30, 60, 60, 60, 15]);
  });
});
