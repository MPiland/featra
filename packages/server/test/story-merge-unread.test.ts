/**
 * BUG-88 review: a story's Merge when GitHub can't say where its PR stands. A PR with no checks yet is an answer, so the
 * checks haven't passed; a PR that couldn't be read, or came without its head commit, isn't one, and Merge says so.
 * Neither ever merges. The real merge on the merge world (story-merge-world.ts); only the platform is faked: GitHub
 * (fake-gh.cjs over a bare remote), the clock and the chat manager.
 */
import { describe, expect, it } from "vitest";
import { MERGE_MESSAGES } from "@featra/work-format";
import { checkRun, type FakeGhState } from "./fake-gh.ts";
import { mergeWorld } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const merge = () => m.merges.merge(w.repo.main, "STORY-1");

/** STORY-1 verified with its PR open and its checks passed, then GitHub changed by `change`. */
async function verifiedThen(change: (state: FakeGhState) => void) {
  await m.start({ yaml: "checksWhere: ci\n" });
  await m.verified();
  await w.gh.change((s) => {
    s.prs[0]!.checks = [checkRun("SUCCESS")];
    change(s);
  });
}

describe("a story's Merge that can't tell where its checks stand (BUG-88)", () => {
  it.each([
    ["the repo requires none", undefined],
    ["the repo requires one that hasn't started", ["ci"]],
  ])("says the checks haven't passed when the PR has none yet and %s", async (_, required) => {
    await verifiedThen((s) => void Object.assign(s.prs[0]!, { checks: [], required }));
    await expect(merge()).rejects.toThrow(MERGE_MESSAGES.stale("STORY-1"));
    expect(await w.callsOf("pr merge")).toEqual([]);
    expect(m.treeExists()).toBe(true);
  });

  it.each<[string, Partial<FakeGhState>]>([
    ["couldn't be read", { viewFails: "error connecting to api.github.com" }],
    ["came without its head commit", { headlessFrom: 1 }],
  ])("says it couldn't read them when the PR %s, and merges once it can", async (_, github) => {
    await verifiedThen((s) => void Object.assign(s, github));
    await expect(merge()).rejects.toThrow("Couldn't read STORY-1's checks. Try again.");
    expect(await w.callsOf("pr merge")).toEqual([]);
    await w.gh.change((s) => {
      delete s.viewFails;
      delete s.headlessFrom;
    });
    await merge();
    expect(await w.callsOf("pr merge")).toHaveLength(1);
  });
});
