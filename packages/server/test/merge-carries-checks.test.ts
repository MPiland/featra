/**
 * Which passed checks count for a story as it merges (BUG-152): a pass of another commit than the one that was merged
 * isn't carried into the feature, by the rule for the folder that outlived its merge (kept-checks-other-commit.test.ts).
 * A merge whose checks passed on the merged commit makes the story Done, however it was merged.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceState, isMerged, MERGE_MESSAGES, UNVERIFIED_WHY, type Card } from "@featra/work-format";
import { GAP_COPY } from "@featra/work-format/evidence-ladder";
import { FAIL, OFFLINE, PASS, RUNNING } from "./accepted-world.ts";
import { localChecksWorld, STAYED_DONE } from "./local-checks-world.ts";
import type { MergeKind } from "./merge-outside.ts";
import { FEATURE_BRANCH, mergeWorld, STORY_BRANCH } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const world = localChecksWorld(m);
const { onFeature, nextPoll, view, done, mergedSeen: merged, onTheWay } = world;

const NEEDS_FIX = `process.exit(require("node:fs").existsSync("fix.txt") ? 0 : 1);\n`;
const KINDS: MergeKind[] = ["merge", "squash", "rebase"];
const git = (...args: string[]) => w.repo.git(w.tree, ...args).trim();
const commit = async (file: string) => {
  await writeFile(join(w.tree, file), "story\n");
  git("add", file);
  git("commit", "-q", "-m", `Add ${file}`);
};
const push = () => git("push", "-q", w.remote, `HEAD:refs/heads/${STORY_BRANCH}`);
const state = (card: Card) => [card.status, evidenceState(card).verified];

describe("a pass of another commit than the merged one", () => {
  it.each(KINDS)("isn't carried into the feature by a %s when it came from a fix that wasn't merged", async (kind) => {
    const checks = await world.accepted("node check.cjs", { script: NEEDS_FIX });
    world.lockFolder();
    await world.mergedOnGithub(kind);
    await commit("fix.txt");
    await w.settle();
    await checks.rerun(w.repo.main, "STORY-1");
    await world.checksIdle();
    expect(state(await w.read())).toEqual(["Done", true]);
    await nextPoll();
    await world.checksIdle();
    await w.settle();
    for (const card of [onFeature(), await w.read()]) {
      expect([isMerged(card), ...state(card)]).toEqual([true, "Acceptance", false]);
      expect(evidenceState(card).accepted).toBe(true);
    }
    expect(await world.unfinished()).not.toBeNull();
    expect((await view()).checks?.note).toBe(
      "Not saved on the card: this folder's commit isn't the one that was merged.",
    );
    expect(await world.gap()).toEqual({ step: "verified", text: GAP_COPY.checksUncounted, action: "mark-done" });
  });

  it("isn't when more was merged than was checked, and the user can mark it done, also after a restart", async () => {
    await done();
    await commit("later.txt");
    push();
    await merged();
    expect(m.treeExists()).toBe(false);
    expect(state(onFeature())).toEqual(["Acceptance", false]);
    const offer = { step: "verified", text: GAP_COPY.checksUncounted, action: "mark-done" };
    expect(await world.gap()).toEqual(offer);
    world.services();
    await world.gap();
    expect(await world.gap()).toEqual(offer);
    await world.mark();
    expect(state(onFeature())).toEqual(["Done", false]);
    expect(onFeature().history.findLast((e) => e.field === "done-anyway")?.to).toBe(UNVERIFIED_WHY.mergedNotPassed);
  });

  it("isn't when the user's Merge finds its PR merged with more than was checked", async () => {
    await done();
    await commit("later.txt");
    push();
    await world.mergedOnGithub();
    await w.settle();
    await m.merges.merge(w.repo.main, "STORY-1");
    await w.settle();
    expect([isMerged(onFeature()), ...state(onFeature())]).toEqual([true, "Acceptance", false]);
  });

  it("isn't when GitHub doesn't say which commit was merged", async () => {
    await done();
    await world.mergedOnGithub();
    await w.gh.change((s) => void delete s.prs[0]!.headSha);
    w.repo.git(w.remote, "update-ref", "-d", `refs/heads/${STORY_BRANCH}`);
    await nextPoll();
    await w.settle();
    expect([isMerged(onFeature()), ...state(onFeature())]).toEqual([true, "Acceptance", false]);
  });
});

/** The user's Merge, and how Featra asked GitHub for it. */
const merge = () => m.merges.merge(w.repo.main, "STORY-1");
const asked = async () => (await w.gh.calls()).filter((c) => c.args.slice(0, 2).join(" ") === "pr merge");

describe("a story checked on this computer whose PR Featra merges on GitHub", () => {
  it("stays Done when its checks passed on the commit that is merged", async () => {
    await done();
    const head = m.tip(STORY_BRANCH);
    await merge();
    await w.settle();
    expect((await asked()).map((c) => c.args.at(-1))).toEqual([head]);
    expect(onTheWay()).toEqual(STAYED_DONE);
    expect(evidenceState(onFeature()).checkedHead).toBe(head);
  });

  it("isn't merged when they passed on an earlier commit", async () => {
    await done();
    const tip = m.tip(FEATURE_BRANCH);
    await commit("later.txt");
    push();
    await expect(merge()).rejects.toThrow(MERGE_MESSAGES.stale("STORY-1"));
    expect(await asked()).toEqual([]);
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
    expect(isMerged(await w.read())).toBe(false);
  });
});

/** STORY-1 Done on CI's pass, before it is merged. */
async function doneInCi() {
  await world.inAcceptance(PASS);
  await world.accept();
  expect(state(await w.read())).toEqual(["Done", true]);
}
/** STORY-1 Done on CI's pass, then given another commit whose checks CI says are `checks`; that commit. */
async function laterInCi(checks: unknown[]) {
  await doneInCi();
  await commit("later.txt");
  push();
  await world.checksAre(checks);
  return m.tip(STORY_BRANCH);
}

describe("a pass that counts for what was merged", () => {
  it.each(KINDS)("keeps a story Done that was checked here, after a %s", async (kind) => {
    await done();
    await merged(kind);
    expect(onTheWay()).toEqual(STAYED_DONE);
  });

  it.each(KINDS)("keeps a story Done that CI checked, after a %s", async (kind) => {
    await doneInCi();
    await merged(kind);
    expect(onTheWay()).toEqual(STAYED_DONE);
  });

  it("counts for a later commit of cards alone, which changes no code", async () => {
    await done();
    git("add", ".featra");
    git("commit", "-q", "-m", "Save the card");
    push();
    await merged();
    expect(onTheWay()).toEqual(STAYED_DONE);
  });

  it("stands on a card of an older Featra, which doesn't say which commit it was for", async () => {
    await done();
    const card = await w.read();
    const history = card.history.filter((e) => !e.to?.startsWith("checked:"));
    await w.repo.write(w.tree, { ...card, history });
    await commit("later.txt");
    push();
    await merged();
    expect(onTheWay()).toEqual(STAYED_DONE);
  });

  it.each([
    ["on GitHub", () => w.gh.change((s) => void (s.atMerge = {}))],
    ["while GitHub stops answering", () => w.gh.change((s) => void (s.atMerge = { viewFails: OFFLINE }))],
  ])("keeps a story Done that Featra merges itself %s", async (_, github) => {
    await doneInCi();
    await github();
    await m.merges.merge(w.repo.main, "STORY-1");
    await w.settle();
    expect(onTheWay()).toEqual(STAYED_DONE);
  });

  it("keeps a story Done that Featra merges itself on this computer", async () => {
    await done({ remote: false });
    await m.merges.merge(w.repo.main, "STORY-1");
    await w.settle();
    expect(onTheWay()).toEqual(STAYED_DONE);
  });
});

describe("a story Done on CI's pass that got another commit before it was merged", () => {
  it("stays Done when CI passed that one too, whose pass its card then has", async () => {
    const head = await laterInCi(PASS);
    await merged();
    expect(onTheWay()).toEqual(STAYED_DONE);
    expect(evidenceState(onFeature()).checkedHead).toBe(head);
  });

  it("stays Done when the user's Merge finds that someone merged it on GitHub, and CI passed that one", async () => {
    const head = await laterInCi(PASS);
    await world.mergedOnGithub();
    await m.merges.merge(w.repo.main, "STORY-1");
    await w.settle();
    expect(onTheWay()).toEqual(STAYED_DONE);
    expect(evidenceState(onFeature()).checkedHead).toBe(head);
  });

  it("stays Done when Featra merges it, as it reads CI's pass itself", async () => {
    await laterInCi(PASS);
    await m.merges.merge(w.repo.main, "STORY-1");
    await w.settle();
    expect(onTheWay()).toEqual(STAYED_DONE);
  });

  it.each([
    ["failed", FAIL, GAP_COPY.prFailing],
    ["are still running", RUNNING, GAP_COPY.prPending],
  ])("isn't Done while its checks %s, and is by itself once they pass", async (_, checks, said) => {
    const head = await laterInCi(checks);
    await merged();
    expect(state(onFeature())).toEqual(["Acceptance", false]);
    await nextPoll();
    expect(state(onFeature())).toEqual(["Acceptance", false]);
    expect((await view()).gaps.find((g) => g.step === "verified")?.text).toBe(said);
    await world.checksAre(PASS, head);
    for (let i = 0; i < 5; i++) await nextPoll();
    expect(state(onFeature())).toEqual(["Done", true]);
  });
});
