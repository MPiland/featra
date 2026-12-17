import { describe, expect, it } from "vitest";
import { logIfSlow, SLOW_MS, slowLine } from "../src/slow-log.ts";
import { scanName } from "../src/work-watch.ts";
import { answerName } from "../src/ws-server.ts";
import { isTimingLine, untimedLog } from "./untimed-log.ts";

/** BUG-82: tests on real git or a real server ignore only the timing lines a busy computer writes. */
describe("untimedLog", () => {
  it("knows a scan's or an answer's timing at any slow time, and no other line", () => {
    const lines: string[] = [];
    logIfSlow((m) => lines.push(m), scanName(true), SLOW_MS + 944);
    logIfSlow((m) => lines.push(m), scanName(false), SLOW_MS);
    logIfSlow((m) => lines.push(m), answerName("work.watch"), SLOW_MS + 1);
    expect(lines.map(isTimingLine)).toEqual([true, true, true]);
    expect(isTimingLine(slowLine(scanName(true), SLOW_MS - 1))).toBe(false);
    expect(isTimingLine(slowLine("Start FEAT-1: reading git", SLOW_MS))).toBe(false);
    expect(isTimingLine(`work scan failed: ${slowLine("", SLOW_MS)}`)).toBe(false);
    expect(isTimingLine(`${answerName("work.watch")} failed: ${slowLine("git", SLOW_MS)}`)).toBe(false);
  });

  it("keeps every line but those timings", () => {
    const logged: string[] = [];
    const log = untimedLog(logged);
    logIfSlow(log, scanName(true), SLOW_MS + 944);
    logIfSlow(log, answerName("draft.approve"), SLOW_MS);
    logIfSlow(log, "Settling FEAT-1: merging", SLOW_MS + 1);
    log("work scan failed: locked");
    expect(logged).toEqual([slowLine("Settling FEAT-1: merging", SLOW_MS + 1), "work scan failed: locked"]);
  });
});
