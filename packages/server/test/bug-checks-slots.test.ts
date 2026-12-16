/**
 * BUG-78: a hung check doesn't hold a runner slot for ten minutes. A bug's run whose own commit moved is stopped once a
 * newer run of the bug is asked for, its process gone and its slot free for the new commit's run, which the card
 * records instead; and a project's own run limit stops a hung run at that limit. Real services, sockets, git, cards and
 * rules; only the Agent SDK and the clocks are faked, and the check command is a small Node script of the project,
 * held until the test lets it go.
 */
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from "vitest";
import { checkedEvent, evidenceState } from "@featra/work-format";
import { bugBranch, type BugBranch } from "./bug-branch.ts";
import { alive, checkCounter } from "./bug-check-command.ts";
import { manualClock, MINUTE } from "./manual-clock.ts";
import { storyWorld, type StoryWorld } from "./story-fixture.ts";

let w: StoryWorld;
let b: BugBranch;
let counter: ReturnType<typeof checkCounter>;
/** The clock the check runs' limit waits on: moved by hand, so no test waits for it. */
const clock = manualClock();

beforeAll(async () => {
  w = await storyWorld({
    drafted: true,
    config: "checksWhere: local\ncheckCommand: node check.cjs\ncheckTimeoutMinutes: 1\n",
    checkTimers: clock.timers,
  });
  b = bugBranch(w);
  counter = checkCounter(w);
  const confirmed = await w.window.ask("checks.set", { dir: w.dir, patch: { confirm: ["command"] } });
  if (confirmed.ok !== true) throw new Error("The check command wasn't confirmed.");
  await b.commit("Add the check", { "check.cjs": counter.check(), "fixed.txt": "fixed\n" });
});
afterAll(() => w.close());

/** Files bug `title`, moves it to Acceptance with the held check, and waits for its run to start: its process id. */
async function heldRun(title: string, file: string) {
  const bug = await b.fileBug(title);
  // Only this bug's checks run, held; however the test ends, the held runs end with it (BUG-74).
  expect(await b.inReview()).toEqual([]);
  await counter.hold();
  onTestFinished(() => counter.release());
  const before = await counter.runs();
  const own = await b.commit(`${bug}: Acceptance`, { "check.cjs": counter.check(true), [file]: "1\n" }, [
    { id: bug, status: "Acceptance" },
  ]);
  await b.read();
  await w.until(async () => (await counter.runs()) === before + 1);
  const pid = (await counter.pids()).at(-1)!;
  return { bug, own, pid, before };
}

describe("a bug's run whose own commit moved (BUG-78 AC1)", () => {
  it("is stopped once a newer run is asked for, and its slot goes to the new commit's run", async () => {
    const { bug, own, pid, before } = await heldRun("Lost cursor", "cursor.txt");
    const next = await b.commit("Tidy cursor", { "cursor.txt": "2\n" });
    await b.read();
    // Still held: the new commit's run starts only once the old run's process is gone and its slot is free.
    await w.until(async () => (await counter.runs()) === before + 2);
    await w.until(() => !alive(pid));
    await counter.release();
    await w.until(() => b.verifiedAt(bug, next));
    expect(b.onBranch(bug).history.some((e) => e.field === "evidence" && e.to === checkedEvent(own))).toBe(false);
    await b.park(bug);
  });
});

describe("a project's run limit (BUG-78 AC3)", () => {
  it("stops a hung check at the limit the project sets", async () => {
    const { bug, own, pid } = await heldRun("Lost hover", "hover.txt");
    // The run waits on the project's limit, one minute, not ten: a moment before it, it still runs.
    expect(clock.timersSet()).toBe(1);
    clock.advance(MINUTE - 1);
    expect(clock.timersSet()).toBe(1);
    clock.advance(1);
    expect(clock.timersSet()).toBe(0);
    await w.until(() => !alive(pid));
    await w.until(() => evidenceState(b.onBranch(bug)).checkedHead === own);
    expect(evidenceState(b.onBranch(bug)).verified).toBe(false);
    const pane = await b.paneOf(bug);
    expect(pane().checks?.last?.output).toMatch(/^Timed out\./);
    await b.park(bug);
  });
});
