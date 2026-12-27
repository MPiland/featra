/** BUG-97: how long Featra waits before it tries again by itself to open a story's PR. */
import { expect, it } from "vitest";
import { createPrTries } from "../src/story-pr-tries.ts";

it("waits twice as long after each failure for the same commit, and never more than 30 minutes", () => {
  let at = Date.parse("2026-11-12T10:00:00Z");
  const tries = createPrTries(() => new Date(at));
  const waited = () => {
    tries.failed("/p", "STORY-1", "abc");
    let minutes = 0;
    for (; tries.waits("/p", "STORY-1", "abc"); minutes++) at += 60_000;
    return minutes;
  };
  expect(Array.from({ length: 8 }, waited)).toEqual([1, 2, 4, 8, 16, 30, 30, 30]);
});
