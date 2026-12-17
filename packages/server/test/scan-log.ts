import { isSlowLine } from "../src/slow-log.ts";
import { scanName } from "../src/work-watch.ts";

/**
 * A watch's log for tests on real git (BUG-82): it adds to `lines` every line but a slow scan's timing, which a busy
 * computer writes for a scan that took a second or more. Any other line is kept, so a test asserting what was logged
 * still fails on it.
 */
export const scanLog =
  (lines: string[]) =>
  (message: string): void => {
    if (![true, false].some((withGit) => isSlowLine(message, scanName(withGit)))) lines.push(message);
  };
