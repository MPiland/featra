/**
 * BUG-115 (review): Stop marks the card first, but doesn't wait for it for long. When the card isn't marked by the
 * limit, the turn is interrupted all the same, once, and marked when the read returns; until then the story takes no
 * merge and no message, so the ended turn isn't taken for a finished one. A read that never returns gives the story
 * back. Real stop, merge, auto-merge, message, settle, scanner and card lane on a real repository; the chat manager,
 * the clock, a read the test holds and the disk's rename (made to fail on demand) are faked, and Stop's two limits are
 * the test's to fire.
 */
import type * as FsPromises from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { isMerged, isStopped, STOP_MESSAGES, type Card } from "@featra/work-format";
import { createChatApi } from "../src/api-chat.ts";
import { ApiError } from "../src/api-error.ts";
import { createStoryMessage } from "../src/story-message.ts";
import { createStoryStop } from "../src/story-stop.ts";
import type { Scan } from "../src/work-scan.ts";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { gate } from "./gate.ts";
import { HALF_THERE, halfRegister } from "./half-registered.ts";
import { LEAD, SESSION } from "./story-merge-world.ts";
import { until } from "./until.ts";

const disk = vi.hoisted(() => ({ failing: false }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  return {
    ...real,
    rename: async (...args: Parameters<typeof real.rename>) => {
      if (disk.failing) throw new Error("The disk is full");
      return real.rename(...args);
    },
  };
});

const { m, w, autoMerge, proven, onFeature, settled, stopAll } = autoMergeWorld();

/** Stop's limits: how long it waits for the mark, and then for the provider and the card. No other timer has them. */
const MARK_MS = 1_111_111;
const ANSWER_MS = 2_222_222;
const timers = new Map<NodeJS.Timeout, { fire: () => void; ms: number }>();
let spies: MockInstance[] = [];
beforeEach(() => {
  timers.clear();
  const { setTimeout: set, clearTimeout: clear } = globalThis;
  spies = [
    vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number, ...rest: unknown[]) => {
      if (ms !== MARK_MS && ms !== ANSWER_MS) return set(fn, ms, ...rest);
      const timer = set(() => {}, 0);
      timers.set(timer, { fire: fn, ms });
      return timer;
    }) as typeof setTimeout),
    vi.spyOn(globalThis, "clearTimeout").mockImplementation((timer) => {
      timers.delete(timer as NodeJS.Timeout);
      clear(timer);
    }),
  ];
});
afterEach(() => {
  disk.failing = false;
  stopAll();
  for (const spy of spies) spy.mockRestore();
});
const waiting = (ms: number) => [...timers].filter(([, t]) => t.ms === ms);
/** The limit `ms` passes, for whoever waits for it now. */
function pass(ms: number) {
  const due = waiting(ms);
  if (due.length === 0) throw new Error(`Nothing waits ${ms} ms`);
  for (const [timer, t] of due) {
    timers.delete(timer);
    t.fire();
  }
}

/** The project's read, whose call `nth` waits until the test opens it: 1 is Stop's look, 2 the one in the card lane. */
function heldRead(nth = 1) {
  const held = gate();
  const reached = gate();
  let calls = 0;
  const read = async (dir: string): Promise<Scan | null> => {
    if (++calls === nth) {
      reached.open();
      await held.passed;
    }
    return w.watches.read(dir);
  };
  return { read, reached: reached.passed, open: held.open, calls: () => calls };
}

/**
 * STORY-1 with work that could merge, its session running a turn; Stop on it, and what its interrupts saw. The turn runs
 * on for a while after an interrupt when it isn't `prompt`.
 */
async function running(read = w.watches.read, prompt = true) {
  await m.start({ remote: false });
  await proven();
  await w.repo.write(w.tree, { ...(await w.read()), agent: "claude", sessions: [SESSION] });
  await w.settle();
  m.running = true;
  /** Whether the card was marked, at each interrupt. */
  const interrupts: boolean[] = [];
  const stops = createStoryStop({
    scan: w.watches.scan,
    read,
    now: w.clock.now,
    lane: m.lane,
    chats: {
      ...m.chats,
      stop: async () => {
        interrupts.push(isStopped(await w.read()));
        m.running = !prompt;
        m.chatsChanged();
      },
      resume: async (_id, before) => before?.(),
      dropQueued: () => false,
    },
    busy: m.merges.busy,
    stopping: w.ending.stopping,
    markMs: MARK_MS,
    interruptMs: ANSWER_MS,
  });
  return { stops, interrupts, stop: () => stops.stop(w.repo.main, "STORY-1") };
}

const errorOf = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (err: unknown) => (err instanceof ApiError ? err.message : err),
  );
const STOPPING = STOP_MESSAGES.stopping("STORY-1");
const message = () =>
  createStoryMessage({ scan: w.watches.read, chats: m.chats, busy: m.merges.busy }).send(
    w.repo.main,
    { story: "STORY-1", text: "Go on." },
    LEAD,
  );

describe("Stop that marks the card in time", () => {
  it("marks first and interrupts once, and its limit is over", async () => {
    const { stop, interrupts } = await running();
    await expect(stop()).resolves.toBeNull();
    expect(interrupts).toEqual([true]);
    expect(isStopped(await w.read())).toBe(true);
    expect(timers.size).toBe(0);
  });
});

describe("Stop while the project's read hangs", () => {
  it("interrupts at the limit and marks the card once the read returns, with nothing let in between", async () => {
    const held = heldRead();
    const { stop, stops, interrupts } = await running(held.read);
    const auto = autoMerge();
    await settled(auto);
    const stopped = stop();
    await held.reached;
    expect(interrupts).toEqual([]);
    pass(MARK_MS);
    // The turn is over, and auto-merge looked at the story as it ended.
    await settled(auto);
    expect(interrupts).toEqual([false]);
    expect(m.running).toBe(false);
    expect(isMerged(onFeature())).toBe(false);

    const chat = createChatApi({
      chats: { ...m.chats, info: () => ({ storyId: "STORY-1" }), dirOf: () => w.repo.main } as never,
      roles: {} as never,
      allowed: {} as never,
      agents: {} as never,
      allow: (dir: string) => dir,
      project: () => w.repo.main,
      busy: m.merges.busy,
    });
    expect(await errorOf(m.merges.merge(w.repo.main, "STORY-1"))).toBe(STOPPING);
    expect(await errorOf(message())).toBe(STOPPING);
    expect(await errorOf(chat("chat.send", { id: SESSION, text: "Go on." }, 1, {} as never))).toBe(STOPPING);
    expect(m.sent).toEqual([]);
    auto.close();

    held.open();
    await expect(stopped).resolves.toBeNull();
    expect(interrupts).toEqual([false]);
    expect(isStopped(await w.read())).toBe(true);
    expect(m.merges.busy(w.repo.main, "STORY-1")).toBeNull();
    await expect(stops.resume(w.repo.main, "STORY-1")).resolves.toBeNull();
    expect(isStopped(await w.read())).toBe(false);
  });

  it("interrupts once, also when the turn still runs as the card is marked", async () => {
    const held = heldRead();
    const { stop, interrupts } = await running(held.read, false);
    const stopped = stop();
    await held.reached;
    pass(MARK_MS);
    held.open();
    await expect(stopped).resolves.toBeNull();
    expect(m.running).toBe(true);
    expect(interrupts).toEqual([false]);
    expect(isStopped(await w.read())).toBe(true);
  });

  it("refuses Resume of a turn that had failed before, until the card is marked", async () => {
    const held = heldRead();
    const { stop, stops } = await running(held.read);
    await w.repo.write(w.tree, { ...(await w.read()), status: "In Progress" });
    await w.settle();
    const { list } = m.chats;
    m.chats.list = (dir) => list(dir).map((c) => (c.running ? c : Object.assign(c, { stalled: true as const })));
    const stopped = stop();
    await held.reached;
    pass(MARK_MS);
    expect(await errorOf(stops.resume(w.repo.main, "STORY-1"))).toBe(STOPPING);
    held.open();
    await expect(stopped).resolves.toBeNull();
  });

  it("says the agent was stopped but the card isn't marked, then why, when the read fails after all", async () => {
    const held = heldRead();
    const { stop, interrupts } = await running(held.read);
    const stopped = errorOf(stop());
    await held.reached;
    pass(MARK_MS);
    const half = await halfRegister(w.repo);
    held.open();
    const said = String(await stopped);
    expect(said.startsWith(`${STOP_MESSAGES.unmarked("STORY-1")} Can't read the project's cards. `)).toBe(true);
    expect(said).toMatch(HALF_THERE);
    expect(interrupts).toEqual([false]);
    expect(m.merges.busy(w.repo.main, "STORY-1")).toBeNull();
    await half.finish();
  });

  it("says so too when the card can't be written after all", async () => {
    const held = heldRead();
    const { stop, interrupts } = await running(held.read);
    const stopped = errorOf(stop());
    await held.reached;
    pass(MARK_MS);
    disk.failing = true;
    held.open();
    expect(await stopped).toBe(`${STOP_MESSAGES.unmarked("STORY-1")} The disk is full`);
    expect(interrupts).toEqual([false]);
    expect(isStopped(await w.read())).toBe(false);
  });

  it.each([
    ["first", 1],
    ["second", 2],
  ])(
    "gives the story back when its %s read never returns: Stop answers, and nothing is marked later",
    async (_, nth) => {
      const held = heldRead(nth);
      const { stop } = await running(held.read);
      const stopped = errorOf(stop());
      await held.reached;
      pass(MARK_MS);
      expect(await errorOf(message())).toBe(STOPPING);
      pass(ANSWER_MS);
      expect(await stopped).toBe(`${STOP_MESSAGES.unmarked("STORY-1")} ${STOP_MESSAGES.noAnswer}`);
      await message();
      expect(m.sent).toEqual([{ chat: SESSION, text: expect.stringContaining("Go on.") }]);
      // The read returns after the user went on: the story isn't marked behind them.
      held.open();
      await until(() => held.calls() === 2);
      await m.lane.exclusive(async () => {});
      expect(isStopped(await w.read())).toBe(false);
    },
  );
});

/** Stop on STORY-1 waiting for a slot, with no agent; whether it left the queue. */
async function queued(card: Partial<Card> = {}) {
  await m.start({ remote: false });
  await w.repo.write(w.tree, { ...(await w.read()), agent: null, ...card });
  await w.settle();
  const queue = { left: false };
  const { list } = m.chats;
  const stops = createStoryStop({
    scan: w.watches.scan,
    read: w.watches.read,
    now: w.clock.now,
    lane: m.lane,
    chats: {
      ...m.chats,
      list: (dir) => list(dir).map((c) => (queue.left ? c : Object.assign(c, { queued: true as const }))),
      stop: async () => {},
      resume: async () => {},
      dropQueued: () => (queue.left ? false : (queue.left = true)),
    },
  });
  return { queue, stop: () => errorOf(stops.stop(w.repo.main, "STORY-1")) };
}

describe("Stop of a story that never started", () => {
  it("says to start it again when its card couldn't be marked", async () => {
    const { queue, stop } = await queued();
    disk.failing = true;
    expect(await stop()).toBe(`${STOP_MESSAGES.leftUnmarked("STORY-1")} The disk is full`);
    expect(queue.left).toBe(true);
  });

  it("says to start it again when the project can't be read", async () => {
    const { queue, stop } = await queued();
    const half = await halfRegister(w.repo);
    const said = String(await stop());
    expect(said.startsWith(`${STOP_MESSAGES.leftUnmarked("STORY-1")} Can't read the project's cards. `)).toBe(true);
    expect(queue.left).toBe(true);
    await half.finish();
  });
});
