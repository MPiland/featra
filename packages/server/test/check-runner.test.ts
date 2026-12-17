/**
 * BUG-78: the runner card checks share (check-runner.ts). One card holds at most one slot, so its hung command, with
 * another of its runs waiting, can't keep a second card's check from starting; a run nobody limits is stopped after
 * ten minutes; and a run stopped while it waits never starts. The one-slot rule is the runner's own guarantee:
 * check-requests already runs a card's checks one at a time, so today's callers never ask for two at once, and these
 * tests ask the runner directly. The real runner and real processes: each card's check command is the bug tests' held
 * script, in a folder of its own. Only the clock is moved by hand. BUG-80: a run killed at its limit or stopped frees
 * its slot even when a grandchild that escaped the kill still holds its output pipes.
 */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { RUN_TIMEOUT_MS } from "../src/check-run.ts";
import { createCheckRequests } from "../src/check-requests.ts";
import { createCommandRunner } from "../src/check-runner.ts";
import { alive, heldCheck } from "./bug-check-command.ts";
import { manualClock } from "./manual-clock.ts";
import { until } from "./until.ts";

const COMMAND = "node check.cjs";

/** A card's folder with the held check command in it; its runs end, let go, when the test does. */
async function cardFolder() {
  const root = await mkdtemp(join(tmpdir(), "featra-runner-"));
  const check = heldCheck(root);
  await writeFile(join(root, "check.cjs"), check.check(true));
  onTestFinished(async () => {
    await check.release();
    await rm(root, { recursive: true, force: true }).catch(() => {});
  });
  return { root, ...check };
}

/** The runner, its clock, and every command it runs stopped when the test ends. */
function runner(limit = 2) {
  const clock = manualClock();
  const made = createCommandRunner(limit, undefined, clock.timers);
  onTestFinished(() => made.cancel());
  return { runner: made, clock };
}

// A guarantee of the runner, for any caller (BUG-78 AC2, review): no caller asks it for two runs of a card today.
describe("one card's hung check (BUG-78 AC2)", () => {
  it("leaves a slot for another card's check while it holds one and has another run waiting", async () => {
    const { runner: r } = runner();
    const one = await cardFolder();
    const two = await cardFolder();
    const first = r.run(COMMAND, one.root, { card: "one" });
    const queued = r.run(COMMAND, one.root, { card: "one" });
    const other = r.run(COMMAND, two.root, { card: "two" });
    // Two slots: two commands start, and the second card's is one of them.
    await until(async () => (await one.runs()) + (await two.runs()) === 2);
    expect(await two.runs()).toBe(1);
    expect(await one.runs()).toBe(1);
    await one.release();
    await two.release();
    await Promise.all([first, queued, other]);
    expect(await one.runs()).toBe(2);
  });

  it("gives a freed slot to the card that waited longest, not to the card that just had one", async () => {
    const { runner: r } = runner();
    const one = await cardFolder();
    const two = await cardFolder();
    const three = await cardFolder();
    const held = [r.run(COMMAND, one.root, { card: "one" }), r.run(COMMAND, two.root, { card: "two" })];
    await until(async () => (await one.runs()) + (await two.runs()) === 2);
    // Card one asks again while it holds its slot, before card three asks.
    const again = r.run(COMMAND, one.root, { card: "one" });
    const third = r.run(COMMAND, three.root, { card: "three" });
    // Card one's run ends and frees its slot: card three, which has had no turn yet, takes it.
    await one.release();
    await held[0];
    await one.hold();
    await until(async () => (await one.runs()) + (await three.runs()) === 2);
    expect(await three.runs()).toBe(1);
    expect(await one.runs()).toBe(1);
    await Promise.all([one.release(), two.release(), three.release()]);
    await Promise.all([...held, again, third]);
  });
});

describe("a run's limit (BUG-78 AC3)", () => {
  it("is ten minutes when nobody sets one", async () => {
    const { runner: r, clock } = runner();
    const one = await cardFolder();
    const run = r.run(COMMAND, one.root, { card: "one" });
    await until(async () => (await one.runs()) === 1);
    clock.advance(RUN_TIMEOUT_MS - 1);
    expect(clock.timersSet()).toBe(1);
    clock.advance(1);
    expect(await run).toMatchObject({ timedOut: true });
  });
});

describe("a run stopped (BUG-78 AC1)", () => {
  it("never starts when stopped while it waits, and its card's next run takes the slot", async () => {
    const { runner: r } = runner();
    const one = await cardFolder();
    const two = await cardFolder();
    const holding = r.run(COMMAND, one.root, { card: "one" });
    const stop = new AbortController();
    const stopped = r.run(COMMAND, one.root, { card: "one", signal: stop.signal });
    stop.abort();
    expect(await stopped).toEqual({ code: null, output: "", timedOut: false });
    // Stopped while it runs, a command is killed at once, and no limit is said to have stopped it.
    const running = new AbortController();
    const other = r.run(COMMAND, two.root, { card: "two", signal: running.signal });
    await until(async () => (await one.runs()) === 1 && (await two.runs()) === 1);
    running.abort();
    const ended = await other;
    expect(ended.code).not.toBe(0);
    expect(ended.timedOut).toBe(false);
    await one.release();
    await holding;
    expect(await one.runs()).toBe(1);
    // The stopped run left its card's line: the card's next run takes the slot and runs to its end (an exit code).
    expect((await r.run(COMMAND, one.root, { card: "one" })).code).not.toBeNull();
    expect(await one.runs()).toBe(2);
  });
});

/** A line of a script that runs Node script `file` with child_process's `how` and `options`. */
const runScript = (how: string, file: string, options: string) =>
  `require("child_process").${how}(process.execPath, [${JSON.stringify(file)}], ${options});\n`;

/**
 * Card one's held check in the runner's only slot, with a grandchild that escapes its process tree as a daemon does:
 * started through a launcher that has already exited (out of `taskkill /T`'s reach), in a session of its own (out of
 * the process group's), it keeps the run's output pipes open until the test lets it go. With `lastWords`, it instead
 * prints a last line as soon as the check's own process is gone, and lets go of the pipes. Card two's check, let go,
 * waits for the slot.
 */
async function escapedRun(signal?: AbortSignal, lastWords = false) {
  const { runner: r, clock } = runner(1);
  const one = await cardFolder();
  const script = join(one.root, "grandchild.cjs");
  const pidFile = join(one.root, "grandchild.pid");
  const gone = `(() => { try { process.kill(Number(process.env.CHECK_PID), 0); return false; } catch { return true; } })()`;
  // It goes once let go, or once its card's folder is gone, whichever cleanup comes first.
  await writeFile(
    script,
    `const fs = require("fs");
fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
setInterval(() => (fs.existsSync(${JSON.stringify(one.gate)}) || !fs.existsSync(${JSON.stringify(one.root)})) && process.exit(0), 50);
${lastWords ? `setInterval(() => ${gone} && (fs.writeSync(1, "last words\\n"), process.exit(0)), 5);\n` : ""}`,
  );
  // Started outside the card's folder, so it never keeps the folder from being removed. The launcher exits outright:
  // on Windows, an unref'd detached child can still keep it from ending on its own.
  const options = `{ cwd: require("os").tmpdir(), detached: true, stdio: "inherit", windowsHide: true }`;
  await writeFile(join(one.root, "launcher.cjs"), `${runScript("spawn", script, options)}process.exit(0);\n`);
  const env = `{ stdio: "inherit", env: { ...process.env, CHECK_PID: String(process.pid) } }`;
  await writeFile(join(one.root, "check.cjs"), runScript("spawnSync", "launcher.cjs", env) + one.check(true));
  const run = r.run(COMMAND, one.root, { card: "one", signal });
  let grandchild = 0;
  onTestFinished(() => void (grandchild > 0 && alive(grandchild) && process.kill(grandchild)));
  const pid = async () => Number(await readFile(pidFile, "utf8").catch(() => "0"));
  // Counted only once the launcher has exited; the grandchild writes its id as it starts.
  await until(async () => (await one.runs()) === 1 && (grandchild = await pid()) > 0);
  const two = await cardFolder();
  await two.release();
  const next = r.run(COMMAND, two.root, { card: "two" });
  return { clock, run, next, grandchild };
}

describe("a run whose grandchild escaped the kill (BUG-80)", () => {
  it("frees its slot at its limit, though the grandchild still holds its output pipes", async () => {
    const { clock, run, next, grandchild } = await escapedRun();
    clock.advance(RUN_TIMEOUT_MS);
    expect(await run).toMatchObject({ timedOut: true });
    // It did escape: the kill couldn't reach it.
    expect(alive(grandchild)).toBe(true);
    // Card two's check takes the slot and runs to its end (an exit code).
    expect((await next).code).not.toBeNull();
  });

  it("frees its slot at once when it is stopped, though the grandchild still holds its output pipes", async () => {
    const stop = new AbortController();
    const { run, next, grandchild } = await escapedRun(stop.signal);
    stop.abort();
    expect(await run).toMatchObject({ timedOut: false });
    expect(alive(grandchild)).toBe(true);
    expect((await next).code).not.toBeNull();
  });

  // Review of PR #157: what reaches the pipes just after the check's own process exits is still read.
  it("keeps the last line printed after the kill, when the pipes then close", async () => {
    const stop = new AbortController();
    const { run, next } = await escapedRun(stop.signal, true);
    stop.abort();
    expect((await run).output).toContain("last words");
    expect((await next).code).not.toBeNull();
  });
});

describe("closing the checks (BUG-78 review)", () => {
  it("lets a run still waiting for a slot go without starting it", async () => {
    const { runner: r } = runner(1);
    const folders = { A: await cardFolder(), B: await cardFolder() };
    const requests = createCheckRequests(
      async () => null,
      () => {},
      "Checks",
    );
    requests.runs(async (_dir, id, { signal }) => {
      await r.run(COMMAND, folders[id as keyof typeof folders].root, { card: id, signal });
      return null;
    });
    const first = requests.request("project", "A");
    await until(async () => (await folders.A.runs()) === 1);
    const waiting = requests.request("project", "B");
    // As the checks close: the requests, then every command running.
    requests.close();
    r.cancel();
    await Promise.all([first, waiting]);
    expect(await folders.B.runs()).toBe(0);
  });
});
