/**
 * The bug tests' check command (STORY-100): a small Node script of the project that fails until `fixed.txt` is in, and
 * counts its runs in a log outside the checkout it runs in.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { StoryWorld } from "./story-fixture.ts";

export function checkCounter(w: StoryWorld) {
  const log = join(w.repo.root, "runs.log");
  return {
    /** How many times the check command has run. */
    runs: async () => (await readFile(log, "utf8").catch(() => "")).split("\n").filter(Boolean).length,
    /** The script, as `check.cjs`. */
    check: () => `const fs = require("fs");
fs.appendFileSync(${JSON.stringify(log)}, "x\\n");
if (!fs.existsSync("fixed.txt")) { console.log("still loses focus"); process.exit(1); }
`,
  };
}
