/**
 * BUG-133: a story the user accepted whose PR was merged on GitHub though its checks failed or never ran can be
 * finished: its card says why it isn't Verified, and the user marks it done anyway. The real mark, PRs, poller, merge,
 * acceptance, scanner and card lane on a real repository and bare remote; `gh`, the clock and the chats are stood in for.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceState, isMerged, MARK_DONE_MESSAGES, parseCard, UNVERIFIED_WHY } from "@featra/work-format";
import { acceptedWorld, FAIL, OFFLINE, PASS, RUNNING } from "./accepted-world.ts";
import { markDoneWorld } from "./mark-done-world.ts";
import { FEATURE_BRANCH, mergeWorld } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const { nextPoll, accept, checksAre, inAcceptance, mergedOnGithub, onFeature, unfinished } = acceptedWorld(m);
const { view, gap, mark, shownAgain } = markDoneWorld(m);

/** STORY-1 accepted, then merged on GitHub with CI saying `checks` of what was merged. */
async function merged(checks: unknown[]) {
  await inAcceptance(FAIL);
  await accept();
  await checksAre(checks);
  const head = await mergedOnGithub();
  await nextPoll();
  expect(isMerged(onFeature())).toBe(true);
  expect(onFeature().status).toBe("Acceptance");
  return head;
}
const offers = (why: string) => ({ step: "verified", text: `Not verified: ${why}.`, action: "mark-done" });
const decided = () => onFeature().history.filter((e) => e.field === "done-anyway");
/** STORY-1 is Done by the user, not Verified, for `why`. */
async function doneFor(why: string) {
  const card = onFeature();
  expect(card.status).toBe("Done");
  expect(evidenceState(card)).toMatchObject({ accepted: true, verified: false });
  expect(card.history.slice(-2)).toMatchObject([
    { field: "done-anyway", from: null, to: why, by: "user" },
    { field: "status", from: "Acceptance", to: "Done", by: "user" },
  ]);
  const shown = await view();
  expect(shown.gaps).toEqual([
    { step: "verified", text: `Not verified: ${why}. You marked it done anyway.`, action: null },
  ]);
  expect(shown.ladder.steps.find((s) => s.step === "verified")).toEqual({ step: "verified", held: false });
  expect(await unfinished()).toBeNull();
}

describe("a story accepted and merged on GitHub without CI's pass", () => {
  it.each([
    ["its checks failed", FAIL, UNVERIFIED_WHY.prFailed],
    ["none ran", [], UNVERIFIED_WHY.noneRan],
  ])("when %s, says so, is marked done by the user, and is Verified once CI passes", async (_, checks, why) => {
    const head = await merged(checks);
    expect(await gap()).toEqual(offers(why));
    expect((await view()).ladder.steps.find((s) => s.step === "verified")?.held).toBe(false);
    expect(await unfinished()).not.toBeNull();

    const before = m.tip(FEATURE_BRANCH);
    await mark();
    await doneFor(why);
    // One commit, of the card alone.
    expect(m.parents(w.repo.main, FEATURE_BRANCH)).toEqual([before]);
    const changed = w.repo.git(w.repo.main, "log", "-1", "--format=%s", "--name-only", FEATURE_BRANCH);
    expect(changed.trim().split(/\n+/)).toEqual(["STORY-1: marked done anyway", expect.stringContaining("STORY-1")]);

    const tip = m.tip(FEATURE_BRANCH);
    for (let i = 0; i < 3; i++) await nextPoll();
    await w.restart();
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
    await checksAre(PASS, head);
    await w.restart();
    expect(evidenceState(onFeature())).toMatchObject({ verified: true, checkedHead: head });
    expect(onFeature().status).toBe("Done");
    expect(decided()).toHaveLength(1);
    const verified = await view();
    expect(verified.gaps).toEqual([]);
    expect(verified.ladder.steps.every((s) => s.step === "proven" || s.held)).toBe(true);
    // Verified for good: it isn't asked about again.
    const asked = (await w.callsOf("pr view")).length;
    for (let i = 0; i < 3; i++) await nextPoll();
    expect(await w.callsOf("pr view")).toHaveLength(asked);
  });

  it("is still followed by itself once marked done, less and less often", async () => {
    const head = await merged(FAIL);
    await mark();
    const views = (await w.callsOf("pr view")).length;
    // Forty minutes of reads, every two minutes.
    for (let i = 0; i < 20; i++) await nextPoll();
    expect((await w.callsOf("pr view")).length - views).toBeLessThanOrEqual(5);
    await checksAre(PASS, head);
    for (let i = 0; i < 16; i++) await nextPoll();
    expect(evidenceState(onFeature()).verified).toBe(true);
  });

  it("offers nothing while its checks run, refuses it, and is Done by itself once they pass", async () => {
    const head = await merged(RUNNING);
    expect((await gap())?.action).not.toBe("mark-done");
    await expect(mark()).rejects.toThrow(MARK_DONE_MESSAGES.running("STORY-1"));
    expect(onFeature().status).toBe("Acceptance");
    await checksAre(PASS, head);
    for (let i = 0; i < 5; i++) await nextPoll();
    expect(evidenceState(onFeature()).verified).toBe(true);
    expect(onFeature().status).toBe("Done");
    expect(decided()).toEqual([]);
  });

  it("offers nothing while GitHub hasn't been read, and refuses it", async () => {
    await inAcceptance(FAIL);
    await accept();
    await w.gh.change((s) => void (s.checksFail = OFFLINE));
    await mergedOnGithub();
    await w.restart();
    await nextPoll();
    expect(isMerged(onFeature())).toBe(true);
    expect((await gap())?.action).not.toBe("mark-done");
    await expect(mark()).rejects.toThrow(MARK_DONE_MESSAGES.unread("STORY-1"));
    await w.gh.change((s) => void (s.viewFails = OFFLINE));
    await expect(mark()).rejects.toThrow(MARK_DONE_MESSAGES.unread("STORY-1"));
    expect(onFeature().status).toBe("Acceptance");
    expect(decided()).toEqual([]);
  });

  it("keeps the offer while GitHub can't be read for a moment, and takes it back once its checks run again", async () => {
    await merged(FAIL);
    await w.gh.change((s) => void (s.checksFail = OFFLINE));
    for (let i = 0; i < 3; i++) await nextPoll();
    expect(await gap()).toEqual(offers(UNVERIFIED_WHY.prFailed));
    await w.gh.change((s) => {
      delete s.checksFail;
      s.prs[0]!.checksAt = { [s.prs[0]!.headSha!]: RUNNING };
    });
    for (let i = 0; i < 16; i++) await nextPoll();
    expect((await gap())?.action).not.toBe("mark-done");
  });

  it("reads CI again on the click: Verified when it passed meanwhile, refused while it runs again", async () => {
    const head = await merged(FAIL);
    expect(await gap()).toEqual(offers(UNVERIFIED_WHY.prFailed));
    await checksAre(RUNNING, head);
    await expect(mark()).rejects.toThrow(MARK_DONE_MESSAGES.running("STORY-1"));
    await checksAre(PASS, head);
    await mark();
    expect(evidenceState(onFeature())).toMatchObject({ verified: true, checkedHead: head });
    expect(onFeature().status).toBe("Done");
    expect(decided()).toEqual([]);
  });

  it("is written where the feature's branch is checked out", async () => {
    await merged(FAIL);
    const tree = join(w.repo.root, "feature");
    w.repo.git(w.repo.main, "worktree", "add", "-q", tree, FEATURE_BRANCH);
    const tip = m.tip(FEATURE_BRANCH);
    await mark();
    expect(parseCard(await w.repo.read(tree, "STORY-1")).status).toBe("Done");
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
    expect(await unfinished()).toBeNull();
  });

  it("stays done when its folder outlived the merge and is removed later", async () => {
    await inAcceptance(FAIL);
    await accept();
    w.repo.git(w.repo.main, "worktree", "lock", w.tree);
    await mergedOnGithub("squash");
    await nextPoll();
    expect(m.treeExists()).toBe(true);
    expect(isMerged(onFeature())).toBe(true);
    expect(await gap()).toEqual(offers(UNVERIFIED_WHY.prFailed));
    await mark();
    expect((await view()).status).toBe("Done");
    await doneFor(UNVERIFIED_WHY.prFailed);
    w.repo.git(w.repo.main, "worktree", "unlock", w.tree);
    w.repo.git(w.repo.main, "worktree", "remove", "--force", w.tree);
    await w.settle();
    await doneFor(UNVERIFIED_WHY.prFailed);
  });

  it("can be finished when its PR was closed, not merged, as its work got into the feature another way", async () => {
    await inAcceptance(FAIL);
    await accept();
    const head = await mergedOnGithub();
    const { url } = (await w.gh.load()).prs[0]!;
    await m.merges.merged(w.repo.main, "STORY-1", { url, head, base: FEATURE_BRANCH });
    await w.gh.change((s) => void (s.prs[0]!.state = "CLOSED"));
    await w.restart();
    expect(isMerged(onFeature())).toBe(true);
    expect(await gap()).toEqual(offers(UNVERIFIED_WHY.prFailed));
    await mark();
    await doneFor(UNVERIFIED_WHY.prFailed);
  });

  it("offers nothing until it is known where its checks run, and then without a click", async () => {
    await merged(FAIL);
    // The project hasn't chosen where, and GitHub doesn't say whether it is public.
    await writeFile(join(w.repo.main, ".featra", "config.yaml"), "version: 1\n");
    await mkdir(join(w.repo.main, ".github", "workflows"), { recursive: true });
    await writeFile(join(w.repo.main, ".github", "workflows", "ci.yml"), "on: push\n");
    // What Featra found about GitHub before is kept for a minute.
    w.clock.advance(60_000);
    await w.settle();
    expect((await gap())?.action).not.toBe("mark-done");
    await expect(mark()).rejects.toThrow(MARK_DONE_MESSAGES.unknown("STORY-1"));
    await w.gh.change((s) => void (s.visibility = "PUBLIC"));
    w.clock.advance(60_000);
    const news = shownAgain();
    await gap();
    await news;
    expect(await gap()).toEqual(offers(UNVERIFIED_WHY.prFailed));
  });
});
