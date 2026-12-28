/**
 * Merging a story whose open PR someone pointed at another branch on GitHub (BUG-104): nothing merges there, whether
 * the user clicks Merge or auto-merge tries, and what was merged there all the same isn't recorded as merged into the
 * feature. Real merge, auto-merge, PR poller, scanner and git over a bare remote; GitHub, the chats and the clock are
 * faked.
 */
import { afterEach, expect, it } from "vitest";
import {
  isMerged,
  MERGE_FOR_AGENT,
  MERGE_MESSAGES,
  MERGE_RETRYING,
  notMergedOf,
  notMergedSummary,
} from "@featra/work-format";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { MINUTE } from "./manual-clock.ts";
import { mergeOn } from "./bare-remote.ts";
import { FEATURE_BRANCH, LEAD, STORY_BRANCH } from "./story-merge-world.ts";

const RELEASE = "release/1";
const GH_DOWN = "error connecting to api.github.com";
const { m, w, autoMerge, proven, onFeature, settled, stopAll } = autoMergeWorld();
const merge = () => m.merges.merge(w.repo.main, "STORY-1");
const onGithub = (branch: string) => w.repo.git(w.remote, "rev-parse", `refs/heads/${branch}`).trim();
const merges = async () => (await w.callsOf("pr merge")).length;
const base = (branch: string) => w.gh.change((s) => void (s.prs[0]!.base = branch));
const told = (reason: string) => ({
  chat: LEAD,
  notice: { story: "STORY-1", outcome: "not merged", summary: notMergedSummary(FEATURE_BRANCH, reason) },
});

afterEach(stopAll);

/** STORY-1 is Proven with its PR open; GitHub also has `RELEASE`, at this commit. */
async function open() {
  await m.start();
  await proven();
  w.repo.git(w.remote, "branch", RELEASE, FEATURE_BRANCH);
  return onGithub(RELEASE);
}
/** Nothing of STORY-1 went anywhere: neither its record, its folder nor its feature. */
async function untouched(feature: string) {
  expect(isMerged(await w.read())).toBe(false);
  expect(isMerged(onFeature())).toBe(false);
  expect(m.tip(FEATURE_BRANCH)).toBe(feature);
  expect(m.treeExists()).toBe(true);
  expect(m.hasBranch(STORY_BRANCH)).toBe(true);
}
async function poll() {
  w.clock.advance(2 * MINUTE);
  await w.settle();
  await w.settle();
  await m.outside.idle();
}

it("isn't merged into the other branch by Merge, which says to change the PR's base back, and merges after that", async () => {
  const release = await open();
  const feature = m.tip(FEATURE_BRANCH);
  await base(RELEASE);
  await expect(merge()).rejects.toThrow(MERGE_MESSAGES.prBase("STORY-1", RELEASE, FEATURE_BRANCH));
  expect(await merges()).toBe(0);
  expect(onGithub(RELEASE)).toBe(release);
  await untouched(feature);
  await base(FEATURE_BRANCH);
  await merge();
  expect(isMerged(onFeature())).toBe(true);
  expect(m.treeExists()).toBe(false);
});

it("isn't merged while GitHub doesn't say which branch its PR goes into", async () => {
  await open();
  const feature = m.tip(FEATURE_BRANCH);
  await w.gh.change((s) => void (s.baseless = true));
  await expect(merge()).rejects.toThrow(MERGE_MESSAGES.prUnread("STORY-1"));
  expect(await merges()).toBe(0);
  await untouched(feature);
});

it("ends as merged elsewhere when its base changes while Featra merges it", async () => {
  const release = await open();
  await poll();
  const feature = m.tip(FEATURE_BRANCH);
  await w.gh.change((s) => void (s.atMerge = { base: RELEASE }));
  await expect(merge()).rejects.toThrow(MERGE_MESSAGES.prElsewhere("STORY-1", RELEASE));
  await w.settle();
  await m.outside.idle();
  expect(onGithub(RELEASE)).not.toBe(release);
  await untouched(feature);
  // Read again right after it, not at the next poll.
  expect(w.prs.prState(w.repo.main, "STORY-1")).toMatchObject({ elsewhere: RELEASE, create: true });
  expect(m.outside.watch(() => {}).items).toMatchObject([{ story: "STORY-1" }]);
});

it("is recorded as merged when its PR can't be read after it, as its feature has the work", async () => {
  await open();
  await w.gh.change((s) => void (s.atMerge = { viewFails: GH_DOWN }));
  await merge();
  expect(isMerged(onFeature())).toBe(true);
  expect(m.treeExists()).toBe(false);
});

it("isn't recorded as merged when its PR can't be read after it and its feature lacks the work", async () => {
  await open();
  const feature = m.tip(FEATURE_BRANCH);
  await w.gh.change((s) => void (s.atMerge = { base: RELEASE, viewFails: GH_DOWN }));
  await expect(merge()).rejects.toThrow(MERGE_MESSAGES.prUnread("STORY-1"));
  await untouched(feature);
});

it("waits with auto-merge on: the Dev Lead is told once, and it merges by itself once the base is back", async () => {
  const release = await open();
  const feature = m.tip(FEATURE_BRANCH);
  await base(RELEASE);
  const auto = autoMerge();
  await settled(auto);
  const why = MERGE_RETRYING.prBase("STORY-1", RELEASE, FEATURE_BRANCH);
  for (let i = 0; i < 3; i++) {
    expect(m.notices).toEqual([told(why)]);
    expect(m.logs).toEqual([`STORY-1 didn't merge on its own: ${why}`]);
    w.clock.advance(2 * MINUTE);
    await settled(auto);
  }
  expect(await merges()).toBe(0);
  expect(onGithub(RELEASE)).toBe(release);
  await untouched(feature);
  // Not its own refusal, which would stand until another commit.
  expect(notMergedOf(await w.read())).toBeNull();
  await base(FEATURE_BRANCH);
  w.clock.advance(2 * MINUTE);
  await settled(auto);
  expect(isMerged(onFeature())).toBe(true);
  expect(m.notices.map((n) => n.notice.outcome)).toEqual(["not merged", "merged"]);
});

it("tells the Dev Lead once where its PR went when that happens while auto-merge merges it", async () => {
  await open();
  const feature = m.tip(FEATURE_BRANCH);
  await w.gh.change((s) => void (s.atMerge = { base: RELEASE }));
  const auto = autoMerge();
  await settled(auto);
  for (let i = 0; i < 2; i++) {
    w.clock.advance(2 * MINUTE);
    await settled(auto);
  }
  const why = MERGE_MESSAGES.prElsewhere("STORY-1", RELEASE);
  // The lead is told to ask the user; the card keeps the user's own next step.
  expect(m.notices).toEqual([told(MERGE_FOR_AGENT.prElsewhere("STORY-1", RELEASE))]);
  expect(notMergedOf(await w.read())?.reason).toBe(why);
  await untouched(feature);
  mergeOn(w.repo.git, w.remote, FEATURE_BRANCH, RELEASE);
  await merge();
  expect(isMerged(onFeature())).toBe(true);
});
