/**
 * When "Mark done anyway" (BUG-133) writes nothing: the feature's copy of the card can't take it or can't be read, or
 * Featra closed meanwhile. And how it is written while the story's folder outlived the merge (BUG-136): to the feature
 * first, with an Accept that only the folder has, and again when only half of it was.
 */
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  evidenceState,
  isMerged,
  MARK_DONE_MESSAGES,
  parseCard,
  recordAcceptance,
  UNVERIFIED_WHY,
} from "@featra/work-format";
import { ownedIn } from "../src/card-actions.ts";
import type { MarkDone } from "../src/mark-done.ts";
import { closeServices } from "../src/services-close.ts";
import { acceptedWorld, FAIL } from "./accepted-world.ts";
import { gate } from "./gate.ts";
import { markDoneWorld } from "./mark-done-world.ts";
import { FEATURE_BRANCH, mergeWorld } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const { nextPoll, accept, featureFolder, inAcceptance, lockFolder, mergedOnGithub, onFeature } = acceptedWorld(m);
const { services, view, gap, mark, beforeWrite, writes } = markDoneWorld(m);

const git = (...args: string[]): string => w.repo.git(w.repo.main, ...args);
/** What the user is told when a mark is refused; empty when it isn't. */
const refusalOf = (marking: Promise<unknown>) =>
  marking.then(
    () => "",
    (err: Error) => err.message,
  );
const owned = async () => ownedIn(await w.watches.scan(w.repo.main), "STORY-1");

/**
 * STORY-1 merged on GitHub though its checks failed while its folder stays, by `hold`, with the user's Accept in that
 * folder alone, as a Featra before BUG-136 wrote it.
 */
async function keptAccepted(hold: () => unknown) {
  await inAcceptance(FAIL);
  await hold();
  await mergedOnGithub();
  await nextPoll();
  await w.repo.write(w.tree, recordAcceptance(await w.read(), true, "user", w.clock.now().toISOString()));
  await w.settle();
  expect(m.treeExists()).toBe(true);
  expect(isMerged(onFeature())).toBe(true);
}
const inert = { close: () => {}, idle: async () => {}, ready: async () => {}, flush: async () => {} };
/** Featra's services end, in their real order; only the mark is running. */
const closeFeatra = (markDone: MarkDone) =>
  closeServices({
    stopListening: () => {},
    proof: { browser: { close: async () => {} }, servers: { stopAll: () => {} } },
    checks: inert,
    markDone,
    prs: inert,
    followers: [],
    needs: inert,
    settingsChanges: inert,
    chats: inert,
    watches: inert,
    roleWatches: inert,
    scanner: inert,
  });

describe("marking a merged story done", () => {
  it.each<[string, () => unknown]>([
    ["is locked", lockFolder],
    ["has a file of the user's", () => writeFile(join(w.tree, "mine.txt"), "mine\n")],
  ])("brings the Accept to the feature too when the folder, which %s, alone has it", async (_, hold) => {
    await keptAccepted(hold);
    expect(evidenceState(onFeature()).accepted).toBe(false);
    const before = m.tip(FEATURE_BRANCH);
    expect((await gap())?.action).toBe("mark-done");
    await mark();
    expect(m.parents(w.repo.main, FEATURE_BRANCH)).toEqual([before]);
    expect(await w.read()).toEqual(onFeature());

    await rm(w.tree, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    git("worktree", "remove", "--force", "--force", w.tree);
    await w.settle();
    expect(m.treeExists()).toBe(false);
    expect((await view()).status).toBe("Done");
    expect(evidenceState(onFeature()).accepted).toBe(true);
    expect(onFeature().history.at(-2)).toMatchObject({
      field: "done-anyway",
      to: UNVERIFIED_WHY.prFailed,
      by: "user",
    });
  });

  it("finishes a mark that reached the feature but not the folder", async () => {
    await keptAccepted(lockFolder);
    const waiting = await w.read();
    writes.push(async () => {
      throw new Error("The disk is away.");
    });
    expect(await refusalOf(mark())).toBe(`${MARK_DONE_MESSAGES.savedInFeature("STORY-1")} The disk is away.`);
    expect(onFeature().status).toBe("Done");
    expect(await w.read()).toEqual(waiting);
    await mark();
    expect(await w.read()).toEqual(onFeature());
    expect((await view()).status).toBe("Done");
    expect(onFeature().history.filter((e) => e.field === "done-anyway")).toHaveLength(1);
  });

  it("is refused with its reason when the feature's branch is gone, and nothing is written", async () => {
    await keptAccepted(lockFolder);
    git("branch", "-D", FEATURE_BRANCH);
    const card = await w.read();
    expect(await refusalOf(mark())).toBe(MARK_DONE_MESSAGES.noBranch(FEATURE_BRANCH));
    expect(await w.read()).toEqual(card);
  });

  it("is refused while its card has changes where the feature's branch is checked out, which stay", async () => {
    await keptAccepted(lockFolder);
    const tree = featureFolder();
    const edited = { ...onFeature(), title: "The user's own title" };
    await w.repo.write(tree, edited);
    const card = await w.read();
    const tip = m.tip(FEATURE_BRANCH);
    expect(await refusalOf(mark())).toBe(MARK_DONE_MESSAGES.edited("STORY-1"));
    expect(parseCard(await w.repo.read(tree, "STORY-1"))).toEqual(edited);
    expect(await w.read()).toEqual(card);
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
  });
  it("is refused when its card can't be read on its feature's branch, whatever main's copy says", async () => {
    await inAcceptance(FAIL);
    await accept();
    await mergedOnGithub();
    await nextPoll();
    await w.repo.write(w.repo.main, onFeature());
    w.repo.commit(w.repo.main, "The card on main too");
    await w.repo.commitOn(FEATURE_BRANCH, (tree) => writeFile(w.repo.file(tree, "STORY-1"), ""), "Empty the card");
    await w.settle();
    expect((await owned())?.owned).toMatchObject({ ownerUnread: true, card: { status: "Acceptance" } });
    const tip = m.tip(FEATURE_BRANCH);
    const asked = (await w.callsOf("pr view")).length;
    await expect(mark()).rejects.toThrow(MARK_DONE_MESSAGES.readOnly);
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
    expect(await w.callsOf("pr view")).toHaveLength(asked);
  });

  it("stops when Featra closed while GitHub was asked: nothing is read or written any more", async () => {
    await inAcceptance(FAIL);
    await accept();
    await mergedOnGithub();
    await nextPoll();
    const { marks } = services();
    const answer = gate();
    const asked = gate();
    const { github } = w.settings;
    w.settings.github = async (dir) => {
      asked.open();
      await answer.passed;
      return github(dir);
    };
    const { scan, read } = w.watches;
    let late = 0;
    const tip = m.tip(FEATURE_BRANCH);
    const refusal = refusalOf(marks.mark(w.repo.main, "STORY-1"));
    await asked.passed;
    await closeFeatra(marks);
    w.watches.scan = (dir) => (late++, scan(dir));
    w.watches.read = (dir) => (late++, read(dir));
    answer.open();
    expect(await refusal).toBe(MARK_DONE_MESSAGES.closing("STORY-1"));
    expect(late).toBe(0);
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
  });

  it("scans the project no more when Featra closed as it was written", async () => {
    await inAcceptance(FAIL);
    await accept();
    await mergedOnGithub();
    await nextPoll();
    const { marks } = services();
    let late = 0;
    beforeWrite(async () => {
      await closeFeatra(marks);
      const { scan } = w.watches;
      w.watches.scan = (dir) => (late++, scan(dir));
    });
    await marks.mark(w.repo.main, "STORY-1");
    expect(onFeature().status).toBe("Done");
    expect(late).toBe(0);
  });
});
