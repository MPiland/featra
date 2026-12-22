import { afterEach, describe, expect, it, vi } from "vitest";
import { processMeasure, SLOW_MS, STALL_EVERY_MS, STALL_MS, timed, watchStalls } from "../src/slow-log.ts";

/** BUG-46: the host's log says which answer or scan was slow, and when the server's event loop was blocked. */
describe("timed", () => {
  it("logs work that took SLOW_MS or more, by name and time, and nothing for quicker work", async () => {
    const log = vi.fn<(message: string) => void>();
    let t = 0;
    const clock = () => t;
    await timed(log, "quick answer", async () => (t += SLOW_MS - 1), clock);
    expect(log).not.toHaveBeenCalled();
    await expect(timed(log, "work.watch answer", async () => (t += SLOW_MS + 234), clock)).resolves.toBe(
      2 * SLOW_MS + 233,
    );
    expect(log).toHaveBeenCalledWith(`work.watch answer took ${SLOW_MS + 234} ms`);
  });

  it("logs a slow failure too, and passes the failure on", async () => {
    const log = vi.fn<(message: string) => void>();
    let t = 0;
    const failing = timed(
      log,
      "draft.approve answer",
      async () => {
        t = 2000;
        throw new Error("no");
      },
      () => t,
    );
    await expect(failing).rejects.toThrow("no");
    expect(log).toHaveBeenCalledWith("draft.approve answer took 2000 ms");
  });
});

describe("watchStalls", () => {
  afterEach(() => vi.useRealTimers());

  it("logs a check that came STALL_MS or more late, with how late, and not a check on time", () => {
    vi.useFakeTimers();
    const log = vi.fn<(message: string) => void>();
    let t = 0;
    const { stop } = watchStalls(log, { now: () => t });
    t += STALL_EVERY_MS;
    vi.advanceTimersByTime(STALL_EVERY_MS);
    t += STALL_EVERY_MS + STALL_MS - 1;
    vi.advanceTimersByTime(STALL_EVERY_MS);
    expect(log).not.toHaveBeenCalled();
    t += STALL_EVERY_MS + 700;
    vi.advanceTimersByTime(STALL_EVERY_MS);
    expect(log).toHaveBeenCalledExactlyOnceWith("The server was blocked for 700 ms");
    stop();
  });

  it("names the process it watches, so the desktop app's own stalls are told apart (BUG-83)", () => {
    vi.useFakeTimers();
    const log = vi.fn<(message: string) => void>();
    let t = 0;
    const { stop } = watchStalls(log, { now: () => t, who: "app" });
    t += STALL_EVERY_MS + 4000;
    vi.advanceTimersByTime(STALL_EVERY_MS);
    expect(log).toHaveBeenCalledExactlyOnceWith("The app was blocked for 4000 ms");
    stop();
  });

  it("skips the one check after the computer wakes from sleep, and logs the next stall (BUG-83)", () => {
    vi.useFakeTimers();
    const log = vi.fn<(message: string) => void>();
    let t = 0;
    const watch = watchStalls(log, { now: () => t, who: "app" });
    watch.resumed();
    t += STALL_EVERY_MS + 60_000;
    vi.advanceTimersByTime(STALL_EVERY_MS);
    expect(log).not.toHaveBeenCalled();
    t += STALL_EVERY_MS + 700;
    vi.advanceTimersByTime(STALL_EVERY_MS);
    expect(log).toHaveBeenCalledExactlyOnceWith("The app was blocked for 700 ms");
    watch.stop();
  });

  it("skips the overdue check that runs before the wake event, once told the computer went to sleep (BUG-83)", () => {
    vi.useFakeTimers();
    const log = vi.fn<(message: string) => void>();
    let t = 0;
    const watch = watchStalls(log, { now: () => t, who: "app" });
    watch.suspended();
    t += STALL_EVERY_MS + 60_000;
    vi.advanceTimersByTime(STALL_EVERY_MS);
    watch.resumed();
    t += STALL_EVERY_MS;
    vi.advanceTimersByTime(STALL_EVERY_MS);
    expect(log).not.toHaveBeenCalled();
    t += STALL_EVERY_MS + 700;
    vi.advanceTimersByTime(STALL_EVERY_MS);
    expect(log).toHaveBeenCalledExactlyOnceWith("The app was blocked for 700 ms");
    watch.stop();
  });

  it("says the CPU used in the late check's window and the window's start, in UTC, given a measure (BUG-50)", () => {
    vi.useFakeTimers();
    const log = vi.fn<(message: string) => void>();
    let t = 0;
    let cpu = 40;
    const wall = Date.UTC(2026, 11, 22, 10, 0, 0, 0);
    const { stop } = watchStalls(log, { now: () => t, measure: { cpuMs: () => cpu, wallMs: () => wall + t } });
    t += STALL_EVERY_MS;
    cpu += 3;
    vi.advanceTimersByTime(STALL_EVERY_MS);
    t += STALL_EVERY_MS + 1200;
    cpu += 12.4;
    vi.advanceTimersByTime(STALL_EVERY_MS);
    expect(log).toHaveBeenCalledExactlyOnceWith(
      "The server was blocked for 1200 ms (CPU 12 ms of it, from 10:00:00.250 UTC)",
    );
    t += STALL_EVERY_MS + 900;
    cpu += 1140;
    vi.advanceTimersByTime(STALL_EVERY_MS);
    expect(log).toHaveBeenLastCalledWith(
      "The server was blocked for 900 ms (CPU 1140 ms of it, from 10:00:01.700 UTC)",
    );
    stop();
  });

  it("measures the process's own CPU time, which grows as it works, and the wall clock (BUG-50)", () => {
    // Windows counts CPU time in steps of about 15.6 ms, so the loop works until the count moves, up to a deadline.
    const before = processMeasure.cpuMs();
    const deadline = performance.now() + 2000;
    while (processMeasure.cpuMs() <= before && performance.now() < deadline);
    expect(processMeasure.cpuMs()).toBeGreaterThan(before);
    const wall = processMeasure.wallMs();
    expect(Math.abs(wall - Date.now())).toBeLessThan(1000);
  });

  it("wakes the server at most four times a second for the whole life of the app", () => {
    vi.useFakeTimers();
    const clock = vi.fn<() => number>(() => 0);
    const { stop } = watchStalls(() => {}, { now: clock });
    clock.mockClear();
    vi.advanceTimersByTime(1000);
    expect(clock.mock.calls.length).toBeLessThanOrEqual(4);
    stop();
  });
});
