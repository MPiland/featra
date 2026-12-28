/**
 * The world of Stop's tests while the card isn't marked in time (BUG-115): the auto-merge world with the real stop on
 * STORY-1's running session. The chat manager, the clock and a read the test holds are faked, and Stop's two limits are
 * the test's to fire (`pass`).
 */
import { afterEach, beforeEach, vi, type MockInstance } from "vitest";
import { isStopped, STOP_MESSAGES } from "@featra/work-format";
import { createChatApi } from "../src/api-chat.ts";
import { ApiError } from "../src/api-error.ts";
import { createStoryMessage } from "../src/story-message.ts";
import { createStoryStop } from "../src/story-stop.ts";
import type { Scan } from "../src/work-scan.ts";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { gate } from "./gate.ts";
import { LEAD, SESSION } from "./story-merge-world.ts";

/** Stop's limits: how long it waits for the mark, and then for the provider and the card. No other timer has them. */
export const MARK_MS = 1_111_111;
export const ANSWER_MS = 2_222_222;
export const STOPPING = STOP_MESSAGES.stopping("STORY-1");

export const errorOf = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (err: unknown) => (err instanceof ApiError ? err.message : err),
  );

export function stopWorld() {
  const world = autoMergeWorld();
  const { m, w, proven, stopAll } = world;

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

  /** The project's read, whose calls from `nth` on wait until the test opens it: 1 is Stop's look, 2 the one in the card lane. */
  function heldRead(nth = 1) {
    const held = gate();
    const reached = gate();
    let calls = 0;
    const read = async (dir: string): Promise<Scan | null> => {
      if (++calls >= nth) {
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
    let open = true;
    const hooks: { onScan?: () => Promise<unknown> } = {};
    /** Whether the card was marked, at each interrupt. */
    const interrupts: boolean[] = [];
    const stops = createStoryStop({
      scan: async (dir) => {
        await hooks.onScan?.();
        return w.watches.scan(dir);
      },
      read,
      now: w.clock.now,
      lane: m.lane,
      chats: {
        ...m.chats,
        storySession: () => (open ? SESSION : null),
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
    /** The session closes, as when its story is discarded. */
    const close = () => {
      open = false;
      m.running = false;
    };
    return { stops, interrupts, hooks, close, stop: () => stops.stop(w.repo.main, "STORY-1") };
  }
  const message = () =>
    createStoryMessage({ scan: w.watches.read, chats: m.chats, busy: m.merges.busy }).send(
      w.repo.main,
      { story: "STORY-1", text: "Go on." },
      LEAD,
    );

  /** A message the user types in the story's own chat. */
  const userMessage = async () => {
    const chat = createChatApi({
      chats: {
        ...m.chats,
        info: () => ({ storyId: "STORY-1" }),
        dirOf: () => w.repo.main,
        imageLimits: () => null,
        attachmentRules: () => null,
      } as never,
      roles: {} as never,
      allowed: {} as never,
      agents: {} as never,
      allow: (dir: string) => dir,
      project: () => w.repo.main,
      busy: m.merges.busy,
    });
    await chat("chat.send", { id: SESSION, text: "Go on." }, 1, {} as never);
  };

  return { ...world, timers, pass, heldRead, running, message, userMessage };
}

export type HeldRead = ReturnType<ReturnType<typeof stopWorld>["heldRead"]>;
