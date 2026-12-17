import { SERVER_METHODS } from "@featra/work-format";
import { SLOW_MS, slowLine } from "../src/slow-log.ts";
import { scanName } from "../src/work-watch.ts";
import { answerName } from "../src/ws-server.ts";

/** What the server times in tests that run it for real: a work scan, with git or without, and each page answer. */
const TIMED = new Set([scanName(true), scanName(false), ...SERVER_METHODS.map(answerName)]);

/** Whether `message` is the line `logIfSlow` writes for one of the `TIMED` names, at any slow time (BUG-82). */
export function isTimingLine(message: string): boolean {
  const ms = Number(/(\d+) ms$/.exec(message)?.[1]);
  if (!(ms >= SLOW_MS)) return false;
  const what = message.slice(0, message.length - slowLine("", ms).length);
  return TIMED.has(what) && message === slowLine(what, ms);
}

/**
 * A log for tests that run real git or a real server (BUG-82): it adds to `lines` every line but a slow scan's or
 * answer's timing, which a busy computer writes for one that took a second or more. Any other line is kept, so a test
 * asserting what was logged still fails on it.
 */
export const untimedLog =
  (lines: string[]) =>
  (message: string): void => {
    if (!isTimingLine(message)) lines.push(message);
  };
