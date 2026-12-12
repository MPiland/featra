/**
 * The bug tests' check command (STORY-100): a small Node script of the project that fails until `fixed.txt` is in, and
 * counts its runs in a log outside the checkout it runs in. Held, it waits after counting until the test lets it go.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { StoryWorld } from "./story-fixture.ts";

export function checkCounter(w: StoryWorld) {
  const log = join(w.repo.root, "runs.log");
  const gate = join(w.repo.root, "checks.go");
  return {
    /** How many times the check command has run. */
    runs: async () => (await readFile(log, "utf8").catch(() => "")).split("\n").filter(Boolean).length,
    /** The script, as `check.cjs`; `held`, each run waits after counting until `release`. */
    check: (held = false) => `const fs = require("fs");
fs.appendFileSync(${JSON.stringify(log)}, "x\\n");
${held ? `while (!fs.existsSync(${JSON.stringify(gate)})) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);\n` : ""}if (!fs.existsSync("fixed.txt")) { console.log("still loses focus"); process.exit(1); }
`,
    /** Lets held runs finish, and every later one. */
    release: () => writeFile(gate, ""),
  };
}
