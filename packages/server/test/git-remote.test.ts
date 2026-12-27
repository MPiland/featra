/** BUG-97: stopping a git that reaches a remote. Real processes; node stands in for git and for the project's hook. */
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { runRemote } from "../src/git-remote.ts";
import { TEST_PROCESS_LIMIT_MS, until } from "./until.ts";

const limits = { askMs: TEST_PROCESS_LIMIT_MS, pushMs: TEST_PROCESS_LIMIT_MS };
let dir = "";
const wrote = () => join(dir, "pid");
beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), "featra-git-remote-"))));
afterEach(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

/** Writes its process id, then runs until that file is gone. */
const HOOK = `const fs = require("node:fs"); const file = process.argv[1];
fs.writeFileSync(file, process.pid + "\\n"); setInterval(() => fs.existsSync(file) || process.exit(), 50);`;
/** Starts the hook and waits for it, as git does. On Windows node ends its own children as it dies; git doesn't. */
const GIT = `const options = { stdio: "inherit", windowsHide: true, detached: process.platform === "win32" };
require("node:child_process").spawn(process.execPath, ["-e", ...process.argv.slice(1)], options);`;

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

it("ends the processes it started too, such as the project's hook", async () => {
  const stop = new AbortController();
  const run = runRemote(process.execPath, dir, ["-e", GIT, HOOK, wrote()], {
    signal: stop.signal,
    limits,
    prompts: false,
  });
  const said = () => (existsSync(wrote()) ? readFileSync(wrote(), "utf8") : "");
  await until(() => said().endsWith("\n"));
  const pid = Number(said());
  expect(alive(pid)).toBe(true);
  stop.abort();
  expect((await run).code).toBe(1);
  await until(() => !alive(pid));
});

it("starts nothing once it was stopped", async () => {
  const signal = AbortSignal.abort();
  const write = `require("node:fs").writeFileSync(process.argv[1], "ran")`;
  const run = await runRemote(process.execPath, dir, ["-e", write, wrote()], { signal, limits, prompts: false });
  expect(run).toEqual({ code: 1, stdout: "", stderr: "" });
  expect(existsSync(wrote())).toBe(false);
});
