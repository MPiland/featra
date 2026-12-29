/**
 * BUG-131: an accepted story whose PR was merged on GitHub before Featra read that CI passed becomes Done once that is
 * read, and only for the commit that was merged. The real PRs, poller, merge, settle, acceptance, scanner and card lane
 * on a real repository and bare remote; `gh`, the clock and the chats are stood in for.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceState, featureItemsRefusal, isMerged, parseCard } from "@featra/work-format";
import { GAP_COPY } from "@featra/work-format/evidence-ladder";
import { cardViewIn } from "../src/card-actions.ts";
import { createStoryAcceptance } from "../src/story-acceptance.ts";
import { checkRun, junitXml } from "./fake-gh.ts";
import { MERGES, type MergeKind } from "./merge-outside.ts";
import { FEATURE_BRANCH, mergeWorld, STORY_BRANCH } from "./story-merge-world.ts";
import { storyCard } from "./story-prs-world.ts";

const m = mergeWorld();
const { w } = m;
const PASS = [checkRun("SUCCESS")];
const FAIL = [checkRun("FAILURE")];
const RUNNING = [{ ...checkRun("SUCCESS"), status: "IN_PROGRESS", conclusion: "" }];
const OFFLINE = "error connecting to api.github.com";

const nextPoll = async () => {
  w.clock.advance(120_000);
  await w.settle();
  await w.settle();
};
const accept = async () => {
  const acceptance = createStoryAcceptance({
    scan: w.watches.scan,
    now: w.clock.now,
    chats: { storySession: () => null, open: async () => {}, send: () => {} },
    pushAgain: (dir, id) => w.prs.pushAgain(dir, id),
    prHead: (dir, id, url) => w.prs.headOf(dir, id, url),
  });
  await acceptance.accept(w.repo.main, "STORY-1");
  await w.settle();
  await w.settle();
};
/** CI's checks of the commit STORY-1's branch is at. */
const checksAre = (checks: unknown[], head = m.tip(STORY_BRANCH)) =>
  w.gh.change((s) => void (s.prs[0]!.checksAt = { ...s.prs[0]!.checksAt, [head]: checks }));
/** STORY-1 with work of its own, its PR open in review with `checks` read, then moved to Acceptance. */
async function inAcceptance(checks: unknown[], yaml = "", test: string | null = null) {
  await m.start({ yaml: `checksWhere: ci\n${yaml}` });
  await w.repo.write(w.tree, storyCard("In Progress", { acs: [{ text: "It opens", done: false, test }] }));
  await writeFile(join(w.tree, "work.txt"), "story\n");
  w.repo.commit(w.tree, "work");
  await writeFile(join(w.tree, "more.txt"), "story\n");
  w.repo.commit(w.tree, "more work");
  await w.moveOn("In Review");
  await checksAre(checks);
  await nextPoll();
  await w.moveOn("Acceptance");
}
/** Someone merges STORY-1's PR on GitHub, as `kind`; the head it was merged at. */
async function mergedOnGithub(kind: MergeKind = "merge") {
  const headSha = w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim();
  MERGES[kind](w.repo.git, w.remote);
  await w.gh.change((s) => void Object.assign(s.prs[0]!, { state: "MERGED", headSha }));
  return headSha;
}
/** Takes the commit CI passed from the card, as an older Featra left it. */
async function unnamed() {
  const card = await w.read();
  await w.repo.write(w.tree, { ...card, history: card.history.filter((e) => !/^(checked|ci):/.test(e.to ?? "")) });
}
/** Accepted while GitHub can't be read and the card doesn't say which commit CI passed, as an older Featra left it. */
async function acceptedUnread() {
  await inAcceptance(PASS);
  await unnamed();
  await w.gh.change((s) => void (s.viewFails = OFFLINE));
  await w.restart();
  await accept();
  await w.gh.change((s) => void delete s.viewFails);
}
/** Accepted after its checks failed, which then pass at the same commit before Featra reads them again. */
async function acceptedFailed() {
  await inAcceptance(FAIL);
  await accept();
  await checksAre(PASS);
}
const onFeature = () => parseCard(w.repo.show(w.repo.main, FEATURE_BRANCH, "STORY-1"));
const gap = async () => {
  const state = w.prs.prState(w.repo.main, "STORY-1");
  const view = cardViewIn(await w.watches.scan(w.repo.main), "STORY-1", undefined, state);
  return view?.gaps.find((g) => g.step === "verified")?.text;
};
/** Why FEAT-1 isn't finished, as Approve says it; null once it can be approved. */
const unfinished = async () => {
  const scan = (await w.watches.scan(w.repo.main))!;
  const cards = scan.resolution.cards.map((c) => c.card);
  return featureItemsRefusal("FEAT-1", cards, scan.collected.config);
};
const checksRead = async () => (await w.callsOf("pr checks")).length;
const viewed = async () => (await w.callsOf("pr view")).length;

describe.each(["merge", "squash", "rebase"] as const)("merged on GitHub (%s) before CI's pass was read", (kind) => {
  it.each([
    ["while GitHub couldn't be read", acceptedUnread],
    ["after its checks had failed", acceptedFailed],
  ])("a story accepted %s becomes Done by itself, for the commit that was merged", async (_, accepted) => {
    await accepted();
    expect(await w.read()).toMatchObject({ status: "Acceptance" });
    expect(evidenceState(await w.read())).toMatchObject({ accepted: true, verified: false });
    const head = await mergedOnGithub(kind);
    await nextPoll();
    const card = onFeature();
    expect(isMerged(card)).toBe(true);
    expect(evidenceState(card)).toMatchObject({ accepted: true, verified: true, checkedHead: head });
    expect(card.status).toBe("Done");
    expect(await unfinished()).toBeNull();
    const calls = await checksRead();
    await nextPoll();
    expect(await checksRead()).toBe(calls);
  });
});

describe("a story merged on GitHub before its checks passed", () => {
  it.each([
    ["failed", FAIL, GAP_COPY.prFailing],
    ["are still running", RUNNING, GAP_COPY.prPending],
    ["never ran", [], GAP_COPY.noCi],
  ])("isn't Done while they %s, says so, and is Done once they pass", async (_, checks, said) => {
    await inAcceptance(FAIL);
    await accept();
    await checksAre(checks);
    const head = await mergedOnGithub();
    await nextPoll();
    expect(isMerged(onFeature())).toBe(true);
    for (let i = 0; i < 3; i++) await nextPoll();
    expect(evidenceState(onFeature())).toMatchObject({ accepted: true, verified: false });
    expect(onFeature().status).toBe("Acceptance");
    expect(await gap()).toBe(said);
    expect(await unfinished()).not.toBeNull();
    await checksAre(PASS, head);
    for (let i = 0; i < 5; i++) await nextPoll();
    expect(evidenceState(onFeature())).toMatchObject({ verified: true, checkedHead: head });
    expect(onFeature().status).toBe("Done");
    expect(await unfinished()).toBeNull();
  });

  it("loses the Verified it had for another commit, so Accept doesn't make it Done", async () => {
    await inAcceptance(PASS);
    await writeFile(join(w.tree, "late.txt"), "story\n");
    w.repo.commit(w.tree, "After CI's pass");
    w.repo.git(w.tree, "push", "-q", "origin", STORY_BRANCH);
    await checksAre(RUNNING);
    const head = await mergedOnGithub();
    await nextPoll();
    expect(isMerged(onFeature())).toBe(true);
    expect(evidenceState(onFeature()).verified).toBe(false);
    await checksAre(PASS, head);
    await nextPoll();
    expect(evidenceState(onFeature())).toMatchObject({ verified: true, checkedHead: head });
    // Not accepted yet: that stays the user's.
    expect(onFeature().status).toBe("Acceptance");
  });

  it("is Done for the merged commit though its branch here has one that was never sent", async () => {
    await acceptedFailed();
    await w.gh.change((s) => void (s.viewFails = OFFLINE));
    await writeFile(join(w.tree, "late.txt"), "story\n");
    w.repo.commit(w.tree, "Never sent");
    const head = await mergedOnGithub();
    await w.gh.change((s) => void delete s.viewFails);
    await nextPoll();
    expect(evidenceState(onFeature())).toMatchObject({ verified: true, checkedHead: head });
    expect(onFeature().status).toBe("Done");
  });

  it("has its criteria proven too by CI's report of the merged commit, though its branch here has one never sent", async () => {
    const [file, name] = ["test/open.test.ts", "opens"];
    await inAcceptance(RUNNING, "testReportArtifact: test-report-*\n", `${file}::${name}`);
    await accept();
    await checksAre(PASS);
    const headSha = m.tip(STORY_BRANCH);
    await w.gh.change((s) => {
      s.viewFails = OFFLINE;
      s.runs = [
        { id: 11, headSha, artifacts: { "test-report-unit": { "junit.xml": junitXml([[file, name, "passed"]]) } } },
      ];
    });
    await writeFile(join(w.tree, "late.txt"), "story\n");
    w.repo.commit(w.tree, "Never sent");
    await mergedOnGithub();
    await w.gh.change((s) => void delete s.viewFails);
    await nextPoll();
    expect(evidenceState(onFeature())).toMatchObject({ verified: true, provenAcs: [1], checkedHead: headSha });
    expect(onFeature().status).toBe("Done");
  });

  it("is Done once its checks can be read, when they couldn't as it was merged", async () => {
    await acceptedFailed();
    await w.gh.change((s) => void (s.checksFail = OFFLINE));
    await mergedOnGithub();
    await nextPoll();
    expect(isMerged(onFeature())).toBe(true);
    expect(onFeature().status).toBe("Acceptance");
    await w.gh.change((s) => void delete s.checksFail);
    await nextPoll();
    expect(onFeature().status).toBe("Done");
  });

  it("isn't Verified by checks of a PR that went into another branch than its feature's", async () => {
    await acceptedFailed();
    w.repo.git(w.remote, "branch", "release/1", FEATURE_BRANCH);
    await w.gh.change((s) => void Object.assign(s.prs[0]!, { state: "MERGED", base: "release/1" }));
    await nextPoll();
    expect(w.prs.prState(w.repo.main, "STORY-1")?.elsewhere).toBe("release/1");
    expect(evidenceState(await w.read()).verified).toBe(false);
    expect((await w.read()).status).toBe("Acceptance");
  });
});

/** STORY-1 merged on GitHub and here, by a Featra that didn't read what CI said of it. */
async function settledUnread() {
  const head = await mergedOnGithub();
  const { url } = (await w.gh.load()).prs[0]!;
  await m.merges.merged(w.repo.main, "STORY-1", { url, head, base: FEATURE_BRANCH });
  expect(isMerged(onFeature())).toBe(true);
  expect(onFeature().status).toBe("Acceptance");
  expect(m.treeExists()).toBe(false);
  return head;
}

/** As a Featra before this fix left it. */
async function stuck(checks: unknown[]) {
  await inAcceptance(FAIL);
  await accept();
  await checksAre(checks);
  w.prs.close();
  return settledUnread();
}

describe("a story that is stuck already", () => {
  it("keeps a Verified that names no commit while its checks can't be read, and loses it when they failed", async () => {
    await inAcceptance(PASS);
    w.prs.close();
    await unnamed();
    const head = await settledUnread();
    await w.gh.change((s) => void (s.checksFail = OFFLINE));
    await w.restart();
    expect(evidenceState(onFeature()).verified).toBe(true);
    await w.gh.change((s) => void delete s.checksFail);
    await checksAre(FAIL, head);
    await w.restart();
    expect(evidenceState(onFeature()).verified).toBe(false);
  });

  it("becomes Done after a restart, and its feature can be approved then", async () => {
    const head = await stuck(PASS);
    expect(await unfinished()).not.toBeNull();
    await w.restart();
    expect(onFeature().status).toBe("Done");
    expect(evidenceState(onFeature())).toMatchObject({ verified: true, checkedHead: head });
    expect(await unfinished()).toBeNull();
    // One commit, of its card alone.
    const changed = w.repo.git(w.repo.main, "diff", "--name-only", `${FEATURE_BRANCH}~1`, FEATURE_BRANCH).trim();
    expect(changed.split("\n")).toEqual([expect.stringMatching(/^\.featra\/cards\/STORY-1/)]);
  });

  it("becomes Done where its feature's branch is checked out, in that folder", async () => {
    await stuck(PASS);
    const tree = join(w.repo.root, "feature");
    w.repo.git(w.repo.main, "worktree", "add", "-q", tree, FEATURE_BRANCH);
    const tip = m.tip(FEATURE_BRANCH);
    await w.restart();
    expect(parseCard(await w.repo.read(tree, "STORY-1")).status).toBe("Done");
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
    expect(await unfinished()).toBeNull();
  });

  it("is asked about less and less while its checks fail, and not at all once Done", async () => {
    const head = await stuck(FAIL);
    await w.restart();
    const [views, checks] = [await viewed(), await checksRead()];
    // Forty minutes of reads, every two minutes.
    for (let i = 0; i < 20; i++) await nextPoll();
    expect(onFeature().status).toBe("Acceptance");
    expect((await viewed()) - views).toBeLessThanOrEqual(5);
    expect((await checksRead()) - checks).toBeLessThanOrEqual(5);
    await checksAre(PASS, head);
    await w.restart();
    expect(onFeature().status).toBe("Done");
    const done = [await viewed(), await checksRead()];
    for (let i = 0; i < 3; i++) await nextPoll();
    await w.restart();
    expect([await viewed(), await checksRead()]).toEqual(done);
  });
});
