/**
 * What the terminal tests run in a real terminal (terminal-journey.ts):
 * - `size` prints the terminal's size and ends;
 * - `run <folder> <name>` writes its process id to `<folder>/<name>.pid` and runs until it is ended; one named
 *   `stubborn` doesn't end when its terminal hangs up;
 * - `tree <folder>` is such a program with one under it (`child`), and one whose own parent has ended (`orphan`).
 */
const { spawn } = require("node:child_process");
const { renameSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");

const [, , what, dir, name] = process.argv;

function run(as) {
  if (as === "stubborn") process.on("SIGHUP", () => {});
  const file = join(dir, `${as}.pid`);
  // Renamed, so a reader never sees it empty.
  writeFileSync(`${file}.new`, String(process.pid));
  renameSync(`${file}.new`, file);
  setInterval(() => {}, 60_000);
}
const start = (...args) => spawn(process.execPath, [__filename, ...args], { stdio: "ignore" });

/** Starts the orphan from a program that ends at once. On Windows a Node that ends takes its children along; cmd doesn't. */
function startOrphan() {
  if (process.platform !== "win32") return start("leave", dir);
  const orphan = [process.execPath, __filename, "run", dir, "orphan"];
  return spawn("cmd.exe", ["/d", "/c", "start", "/b", "", ...orphan], { stdio: "ignore" });
}

if (what === "size") process.stdout.write(`size=${process.stdout.columns}x${process.stdout.rows}.\n`);
if (what === "run") run(name);
if (what === "tree") {
  run("tree");
  start("run", dir, "child");
  startOrphan();
}
// Starts the orphan and ends, once it runs.
if (what === "leave") start("run", dir, "orphan").once("spawn", () => process.exit(0));
