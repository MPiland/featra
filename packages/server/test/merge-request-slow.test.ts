/**
 * BUG-37: a merge the user allowed that takes a long time, as the real git does on a loaded machine. The real request
 * and merge modules on a real repository in local mode; only the platform is held back: the merge's git waits until
 * the test lets it go, and the clock is moved by hand while it waits.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { runGit } from "../src/git-run.ts";
import { FEATURE_BRANCH, LEAD, mergeWorld, STORY_BRANCH } from "./story-merge-world.ts";

const m = mergeWorld();
const merged = [{ chat: LEAD, notice: { story: "STORY-1", outcome: "merged", summary: `${FEATURE_BRANCH}.` } }];

/** Lets the held merge's git run. */
let release = (): void => {};

/** Starts a merge the user allows, whose git waits until `release` is called. */
async function heldMerge() {
  await m.start({ remote: false });
  await m.verified();
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  m.gitRun = async (...args) => {
    await held;
    return runGit(...args);
  };
  await m.requests.request(m.w.repo.main, { story: "STORY-1" }, LEAD);
  m.answer(true);
}

describe("a slow merge (BUG-37)", () => {
  // A test that failed while the merge was held lets it go, so the world's teardown can wait for it.
  afterEach(() => {
    vi.useRealTimers();
    release();
  });

  it("tells the Dev Lead once it ends, however long that takes", async () => {
    await heldMerge();
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    const seen = m.noticed(1);
    // A minute passes with the merge's git still running.
    await vi.advanceTimersByTimeAsync(60_000);
    vi.useRealTimers();
    release();
    expect(await seen).toEqual(merged);
  });

  it("ends before the test's teardown goes on, so it never races the repository's removal", async () => {
    await heldMerge();
    const ended = m.merging();
    release();
    await ended;
    expect(m.hasBranch(STORY_BRANCH)).toBe(false);
  });
});
