/** What stops a story's merge is news once for each reason at each commit (BUG-98, BUG-100). The clock is faked. */
import { expect, it } from "vitest";
import { createMergeRetry } from "../src/merge-retry.ts";
import { FolderWait } from "../src/story-unfinished.ts";
import { manualClock } from "./manual-clock.ts";

it("says a reason again at a later commit, also when the story was ready at both with nothing seen between", () => {
  const retry = createMergeRetry(manualClock(0).timers, () => {});
  const stopped = (why: string, at: string) => retry.stopped("C:/app", "STORY-1", new FolderWait(why), at);
  expect(stopped("A merge.", "one")).toBe(true);
  expect(stopped("A merge.", "one")).toBe(false);
  expect(stopped("A search.", "one")).toBe(true);
  expect(stopped("A merge.", "one")).toBe(false);
  expect(stopped("A merge.", "two")).toBe(true);
  expect(stopped("A merge.", "two")).toBe(false);
  retry.close();
});
