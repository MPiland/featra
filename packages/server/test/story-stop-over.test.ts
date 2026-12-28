/**
 * BUG-115 (review): Stop whose turn is over, or whose story is gone, before its card is marked. It answers at the limit,
 * and whatever it began never marks the card or touches the turn the user started since. Real stop, message, scanner and
 * card lane on a real repository; the chat manager, the clock, a read the test holds and the moment of the disk's rename
 * are faked, and Stop's two limits are the test's to fire.
 */
import type * as FsPromises from "node:fs/promises";
import { rm } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isStopped, STOP_MESSAGES } from "@featra/work-format";
import { gate } from "./gate.ts";
import { FEATURE_BRANCH, STORY_BRANCH } from "./story-merge-world.ts";
import { ANSWER_MS, errorOf, MARK_MS, STOPPING, stopWorld, type HeldRead } from "./story-stop-world.ts";
import { until } from "./until.ts";

const disk = vi.hoisted(() => ({ writing: undefined as (() => Promise<void>) | undefined }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof FsPromises>();
  return {
    ...real,
    rename: async (...args: Parameters<typeof real.rename>) => {
      await disk.writing?.();
      return real.rename(...args);
    },
  };
});

const { m, w, timers, pass, heldRead, running, message, userMessage } = stopWorld();
afterEach(() => {
  disk.writing = undefined;
});

/** The user goes on with a message, whose turn runs as the read returns: it is left alone, and the card too. */
async function goesOn(held: HeldRead, interrupts: boolean[], stops = 1) {
  const before = [...interrupts];
  await message();
  expect(m.sent).toHaveLength(1);
  m.running = true;
  held.open();
  // Each Stop's late look goes on to the read in the card lane, and no further.
  await until(() => held.calls() === 2 * stops);
  await m.lane.exclusive(async () => {});
  expect(isStopped(await w.read())).toBe(false);
  expect(interrupts).toEqual(before);
  expect(m.running).toBe(true);
}

describe("Stop whose turn is over before the limit, while the read hangs", () => {
  it.each([
    ["first", 1],
    ["second", 2],
  ])("answers at the limit, and its late %s read doesn't touch the user's next turn", async (_, nth) => {
    const held = heldRead(nth);
    const { stop, interrupts } = await running(held.read);
    const stopped = errorOf(stop());
    await held.reached;
    m.running = false;
    pass(MARK_MS);
    expect(await stopped).toBe(STOP_MESSAGES.noAnswer);
    expect(interrupts).toEqual([]);
    expect(timers.size).toBe(0);
    await goesOn(held, interrupts);
  });

  it("answers a second Stop too, after the first one's interrupt", async () => {
    const held = heldRead();
    const { stop, interrupts } = await running(held.read);
    const first = errorOf(stop());
    await held.reached;
    pass(MARK_MS);
    await until(() => !m.running);
    const second = errorOf(stop());
    pass(MARK_MS);
    expect(await second).toBe(STOP_MESSAGES.noAnswer);
    // The first one still waits to mark the card.
    expect(await errorOf(message())).toBe(STOPPING);
    pass(ANSWER_MS);
    expect(await first).toBe(`${STOP_MESSAGES.unmarked("STORY-1")} ${STOP_MESSAGES.noAnswer}`);
    expect(interrupts).toEqual([false]);
    await goesOn(held, interrupts, 2);
  });

  it("answers when the session closed meanwhile", async () => {
    const held = heldRead();
    const { stop, close, interrupts } = await running(held.read);
    const stopped = errorOf(stop());
    await held.reached;
    close();
    pass(MARK_MS);
    expect(await stopped).toBe(STOP_MESSAGES.noAnswer);
    expect(interrupts).toEqual([]);
    held.open();
  });

  it("keeps the story from its user while the card is being written, and leaves the turn after it alone", async () => {
    const { stop, hooks, interrupts } = await running();
    const held = gate();
    const reached = gate();
    disk.writing = () => {
      reached.open();
      return held.passed;
    };
    const stopped = stop();
    await reached.passed;
    m.running = false;
    pass(MARK_MS);
    expect(await errorOf(message())).toBe(STOPPING);
    // The card is marked, and before Stop has answered, the user goes on.
    hooks.onScan = async () => {
      await userMessage();
      m.running = true;
    };
    held.open();
    await expect(stopped).resolves.toBeNull();
    expect(m.sent).toHaveLength(1);
    expect(interrupts).toEqual([]);
  });
});

describe("Stop of a story discarded meanwhile", () => {
  it("says only that the card is gone", async () => {
    const held = heldRead();
    const { stop, close, interrupts } = await running(held.read);
    const stopped = errorOf(stop());
    await held.reached;
    pass(MARK_MS);
    close();
    await discarded();
    held.open();
    expect(await stopped).toBe(STOP_MESSAGES.gone);
    expect(interrupts).toEqual([false]);
  });
});

/** STORY-1 is discarded: its worktree, its branch and its cards are gone. */
async function discarded() {
  const { repo } = w;
  repo.git(repo.main, "worktree", "remove", "--force", w.tree);
  repo.git(repo.main, "branch", "-D", STORY_BRANCH);
  await repo.commitOn(FEATURE_BRANCH, (tree) => rm(repo.file(tree, "STORY-1")), "discard STORY-1");
  await rm(repo.file(repo.main, "STORY-1"));
  repo.commit(repo.main, "discard STORY-1");
}
