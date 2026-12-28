/**
 * Which stories auto-merge still counts as ready while something unfinished in their folder hides that (BUG-100). Real
 * scans of a real repository; the clock is faked.
 */
import { describe, expect, it } from "vitest";
import { readyOf, stillKnown, type Candidate, type Ready } from "../src/auto-merge-ready.ts";
import { FEATURE_BRANCH, mergeWorld } from "./story-merge-world.ts";
import { rebase } from "./unfinished-states.ts";
import { until } from "./until.ts";

const story: Candidate = {
  id: "STORY-1",
  into: FEATURE_BRANCH,
  head: "one",
  checked: "one",
  tip: "two",
  hasPr: false,
  refusal: null,
  history: 3,
};
const last = new Map([[story.id, story]]);
const now = (history: number, off: boolean): Ready => ({
  read: true,
  own: true,
  stories: [],
  others: [{ id: story.id, history, off }],
  tips: ["one"],
});

it("still counts a story whose card is as it was committed, but not one that changed since", () => {
  expect(stillKnown(now(2, false), last)).toEqual([story]);
  expect(stillKnown(now(3, false), last)).toEqual([]);
  expect(stillKnown(now(4, false), last)).toEqual([]);
  expect(stillKnown(now(2, true), last)).toEqual([{ ...story, off: true }]);
  expect(stillKnown(now(2, false), new Map())).toEqual([]);
});

it("forgets a story whose folder is away once no branch is at its commit", () => {
  expect(stillKnown({ ...now(2, true), tips: ["other"] }, last)).toEqual([]);
});

describe("a story with no folder on its branch", () => {
  const m = mergeWorld();
  const { w } = m;

  it("is looked for only while git has a folder off its branch", async () => {
    await m.start({ remote: false });
    await m.verified();
    w.repo.commit(w.tree, "its card");
    const others = async () => readyOf(await w.watches.scan(w.repo.main)).others.filter((o) => o.off);
    expect(await others()).toEqual([]);
    rebase(m);
    // A scan sees it once the repository's watch has heard it.
    await until(async () => (await others()).some((o) => o.id === "STORY-1"));
    w.repo.git(w.tree, "rebase", "--abort");
    w.repo.git(w.repo.main, "worktree", "remove", "--force", w.tree);
    await until(async () => (await others()).length === 0);
  });
});
