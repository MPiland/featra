import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isSlowLine,
  logIfSlow,
  SLOW_MS,
  slowLine,
  STALL_EVERY_MS,
  STALL_MS,
  timed,
  watchStalls,
} from "../src/slow-log.ts";
import { scanName } from "../src/work-watch.ts";
import { scanLog } from "./scan-log.ts";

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

describe("isSlowLine", () => {
  it("knows the line logIfSlow wrote for one name at any slow time, and no other line (BUG-82)", () => {
    const lines: string[] = [];
    logIfSlow((m) => lines.push(m), scanName(true), SLOW_MS + 944);
    expect(lines.map((m) => isSlowLine(m, scanName(true)))).toEqual([true]);
    expect(isSlowLine(lines[0]!, scanName(false))).toBe(false);
    expect(isSlowLine(slowLine(scanName(true), SLOW_MS - 1), scanName(true))).toBe(false);
    expect(isSlowLine("work scan failed: took 1944 ms", scanName(true))).toBe(false);
  });

  it("lets a watch test's log drop only a slow scan's timing (BUG-82)", () => {
    const logged: string[] = [];
    const log = scanLog(logged);
    logIfSlow(log, scanName(true), SLOW_MS + 944);
    logIfSlow(log, scanName(false), SLOW_MS);
    logIfSlow(log, "work.watch answer", SLOW_MS + 1);
    log("work scan failed: locked");
    expect(logged).toEqual([slowLine("work.watch answer", SLOW_MS + 1), "work scan failed: locked"]);
  });
});

describe("watchStalls", () => {
  afterEach(() => vi.useRealTimers());

  it("logs a check that came STALL_MS or more late, with how late, and not a check on time", () => {
    vi.useFakeTimers();
    const log = vi.fn<(message: string) => void>();
    let t = 0;
    const stop = watchStalls(log, () => t);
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

  it("wakes the server at most four times a second for the whole life of the app", () => {
    vi.useFakeTimers();
    const clock = vi.fn<() => number>(() => 0);
    const stop = watchStalls(() => {}, clock);
    clock.mockClear();
    vi.advanceTimersByTime(1000);
    expect(clock.mock.calls.length).toBeLessThanOrEqual(4);
    stop();
  });
});
