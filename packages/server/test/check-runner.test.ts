/**
 * BUG-78: the runner card checks share (check-runner.ts). One card holds at most one slot, so its hung command, with
 * another of its runs waiting, can't keep a second card's check from starting; a run nobody limits is stopped after
 * ten minutes; and a run stopped while it waits never starts. The one-slot rule is the runner's own guarantee:
 * check-requests already runs a card's checks one at a time, so today's callers never ask for two at once, and these
 * tests ask the runner directly. The real runner and real processes: each card's check command is the bug tests' held
 * script, in a folder of its own. Only the clock is moved by hand.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { RUN_TIMEOUT_MS } from "../src/check-run.ts";
import { createCheckRequests } from "../src/check-requests.ts";
import { createCommandRunner } from "../src/check-runner.ts";
import { heldCheck } from "./bug-check-command.ts";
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
