/**
 * BUG-37: a merge the user allowed that is still running as its test ends finishes before the merge world's teardown
 * removes the repository. The real request and merge modules on a real repository in local mode; only the merge's
 * git is held back, until the test is over. The tests run in order: the second reads what the first's teardown left.
 */
import { afterEach, describe, expect, it } from "vitest";
import { LEAD, MERGED, mergeWorld, type MergeWorld } from "./story-merge-world.ts";

let m: MergeWorld;
let held: ReturnType<MergeWorld["hold"]> | undefined;
/** What the Dev Lead had been told once the held merge ended, after the world's teardown. */
let toldAfterTeardown: unknown;

// Registered before the world's own hooks, so it runs after them, once the repository has gone. A merge that ran on
// while the repository went ends unmerged, or fails the world's teardown.
afterEach(async () => {
  if (toldAfterTeardown !== undefined) return;
  await m.merging();
  toldAfterTeardown = [...m.notices];
});
m = mergeWorld();

describe("a merge still running as its test ends (BUG-37)", () => {
  // Runs before the world's teardown: the merge goes on only once the test is over.
  afterEach(() => {
    held?.release();
    held = undefined;
  });

  it("is left running as the test ends", async () => {
    await m.start({ remote: false });
    await m.verified();
    held = m.hold();
    await m.requests.request(m.w.repo.main, { story: "STORY-1" }, LEAD);
    m.answer(true);
    await held.reached;
    expect(m.notices).toEqual([]);
  });

  it("ended merged, before the world's teardown removed the repository", () => {
    expect(toldAfterTeardown).toEqual([MERGED]);
  });
});
