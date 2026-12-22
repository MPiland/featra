/**
 * BUG-37: a merge the user allowed that takes a long time, as the real git does on a loaded machine. The real request
 * and merge modules on a real repository in local mode; only the platform is held back: the merge's git waits until
 * the test lets it go, and the clock is moved by hand while it waits.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { LEAD, MERGED, mergeWorld, STORY_BRANCH, type MergeWorld } from "./story-merge-world.ts";

const m = mergeWorld();
let held: ReturnType<MergeWorld["hold"]> | undefined;

/** Starts a merge the user allows, whose git is held back until `held.release()`. */
async function heldMerge() {
  await m.start({ remote: false });
  await m.verified();
  held = m.hold();
  await m.requests.request(m.w.repo.main, { story: "STORY-1" }, LEAD);
  m.answer(true);
  return held;
}

describe("a slow merge (BUG-37)", () => {
  // A test that failed while the merge was held lets it go, so the world's teardown can wait for it.
  afterEach(() => {
    vi.useRealTimers();
    held?.release();
    held = undefined;
  });

  it("tells the Dev Lead once it ends, however long that takes", async () => {
    const { release } = await heldMerge();
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const seen = m.noticed(1);
    // A minute passes with the merge's git still running.
    await vi.advanceTimersByTimeAsync(60_000);
    vi.useRealTimers();
    release();
    expect(await seen).toEqual([MERGED]);
  });

  it("is waited for by `merging`, which the world's teardown waits on", async () => {
    const { reached, release } = await heldMerge();
    await reached;
    const ended = m.merging();
    release();
    await ended;
    expect(m.hasBranch(STORY_BRANCH)).toBe(false);
  });
});
