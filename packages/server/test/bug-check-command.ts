/**
 * The bug tests' check command (STORY-100): a small Node script of the project that fails until `fixed.txt` is in, and
 * counts its runs in a log outside the checkout it runs in, one line each with its process id. Held, it waits after
 * counting until the test lets it go.
 */
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { StoryWorld } from "./story-fixture.ts";

/** The check command of a project whose runs are counted, and held, in `root`. */
export function heldCheck(root: string) {
  const log = join(root, "runs.log");
  const gate = join(root, "checks.go");
  /** The process id of each run so far, in order. */
  const pids = async () =>
    (await readFile(log, "utf8").catch(() => ""))
      .split("\n")
      .filter(Boolean)
      .map((line) => Number(line));
  return {
    /** The file whose presence lets held runs go. */
    gate,
    pids,
    /** How many times the check command has run. */
    runs: async () => (await pids()).length,
    /** The script, as `check.cjs`; `held`, each run waits after counting until `release`. */
    check: (held = false) => `const fs = require("fs");
fs.appendFileSync(${JSON.stringify(log)}, process.pid + "\\n");
${held ? `while (!fs.existsSync(${JSON.stringify(gate)})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);\n` : ""}if (!fs.existsSync("fixed.txt")) { console.log("still loses focus"); process.exit(1); }
`,
    /** Lets held runs finish, and every later one. */
    release: () => writeFile(gate, ""),
    /** Holds later runs again, after a `release`. */
    hold: () => rm(gate, { force: true }),
  };
}

export const checkCounter = (w: StoryWorld) => heldCheck(w.repo.root);

/** Whether process `pid` is still there. */
export function alive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}
