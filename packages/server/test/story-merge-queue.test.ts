/**
 * A story whose PR GitHub doesn't merge at once: with a merge queue `gh pr merge` succeeds once the PR is queued, with
 * nothing merged yet (BUG-113). It counts as merged only once GitHub says so or its feature has the work. Real merge,
 * auto-merge, PR poller, scanner and git over a bare remote; GitHub, the chats and the clock are faked.
 */
import { afterEach, expect, it } from "vitest";
import { isMerged, MERGE_MESSAGES, MERGE_RETRYING, notMergedOf } from "@featra/work-format";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { MINUTE } from "./manual-clock.ts";
import { mergeOutside } from "./merge-outside.ts";
import { FEATURE_BRANCH, STORY_BRANCH } from "./story-merge-world.ts";

const { m, w, autoMerge, proven, onFeature, settled, stopAll } = autoMergeWorld();
const merge = () => m.merges.merge(w.repo.main, "STORY-1");

afterEach(stopAll);

/** STORY-1 is Proven with its PR open, on a repository with a merge queue; the feature's commit. */
async function open(atMerge: { base?: string } = {}) {
  await m.start();
  await proven();
  w.repo.git(w.remote, "branch", "release/1", FEATURE_BRANCH);
  await w.gh.change((s) => void (s.atMerge = { queued: true, ...atMerge }));
  return m.tip(FEATURE_BRANCH);
}
async function untouched(feature: string) {
  expect(isMerged(await w.read())).toBe(false);
  expect(m.tip(FEATURE_BRANCH)).toBe(feature);
  expect(m.treeExists()).toBe(true);
  expect(m.hasBranch(STORY_BRANCH)).toBe(true);
  expect(w.remoteBranches()).toContain(STORY_BRANCH);
}
/** The queue gets to it: GitHub merges the PR. */
async function queueMerges() {
  mergeOutside(w.repo, w.remote);
  await w.gh.change((s) => void (s.prs[0]!.state = "MERGED"));
}
async function poll() {
  w.clock.advance(2 * MINUTE);
  await w.settle();
  await w.settle();
  await m.outside.idle();
}

it("isn't recorded as merged while its PR is only queued, and is once GitHub merged it", async () => {
  const feature = await open();
  await expect(merge()).rejects.toThrow(MERGE_MESSAGES.prQueued("STORY-1"));
  await poll();
  await untouched(feature);
  await queueMerges();
  await poll();
  expect(isMerged(onFeature())).toBe(true);
  expect(m.treeExists()).toBe(false);
});

it("is recorded as merged when GitHub still calls its PR open but its feature has the work", async () => {
  await open();
  mergeOutside(w.repo, w.remote);
  await merge();
  expect(isMerged(onFeature())).toBe(true);
});

it("says to change the base back when that changed as it was queued", async () => {
  const feature = await open({ base: "release/1" });
  await expect(merge()).rejects.toThrow(MERGE_MESSAGES.prBase("STORY-1", "release/1", FEATURE_BRANCH));
  await untouched(feature);
});

it("waits with auto-merge on, without telling the Dev Lead or marking the card, and merges once GitHub did", async () => {
  const feature = await open();
  const auto = autoMerge();
  for (let i = 0; i < 3; i++) {
    await settled(auto);
    expect(m.notices).toEqual([]);
    expect(m.logs).toEqual([`STORY-1 didn't merge on its own: ${MERGE_RETRYING.prQueued("STORY-1")}`]);
    w.clock.advance(2 * MINUTE);
  }
  await untouched(feature);
  expect(notMergedOf(await w.read())).toBeNull();
  await queueMerges();
  await poll();
  await settled(auto);
  expect(isMerged(onFeature())).toBe(true);
});
