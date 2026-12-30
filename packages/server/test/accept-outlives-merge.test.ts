/**
 * BUG-136: the user accepts a story merged on GitHub whose folder is still there, as it is locked or has a file of
 * theirs. The Accept and its knowledge reach the feature's branch at once, so nothing is lost when the folder goes. The
 * real acceptance, PRs, poller, merge, Mark done anyway, scanner and card lane on a real repository and bare remote;
 * `gh`, the clock and the chats are stood in for.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACCEPT_MESSAGES, evidenceState, handInOf, isMerged, parseCard } from "@featra/work-format";
import { writeAtomic } from "../src/atomic-write.ts";
import { ACCEPT_KNOWLEDGE_ERRORS } from "../src/knowledge-accept.ts";
import { acceptedWorld, FAIL, KEEP_NOTE, NOTE, PASS } from "./accepted-world.ts";
import { markDoneWorld } from "./mark-done-world.ts";
import { FEATURE_BRANCH, mergeWorld } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const world = acceptedWorld(m);
const { nextPoll, accept, featureFolder, inAcceptance, lockFolder, onFeature, removeFolder, unfinished } = world;
const { view, mark } = markDoneWorld(m);

const git = (...args: string[]): string => w.repo.git(w.repo.main, ...args);
const notes = () => git("show", `${FEATURE_BRANCH}:NOTES.md`);

/** A write to a disk that is away. */
const failing = async () => {
  throw new Error("The disk is away.");
};

/** STORY-1, as it is, merged on GitHub while its folder stays. */
async function mergedKept() {
  const head = await world.mergedOnGithub();
  await nextPoll();
  expect(m.treeExists()).toBe(true);
  expect(isMerged(onFeature())).toBe(true);
  expect(evidenceState(onFeature()).accepted).toBe(false);
  return head;
}

describe("accepting a merged story whose folder is still there", () => {
  it.each<[string, () => unknown, () => unknown]>([
    ["is locked", lockFolder, () => {}],
    ["has a file of the user's", () => writeFile(join(w.tree, "mine.txt"), "mine\n"), lockFolder],
  ])("is saved on the feature's branch when the folder %s, and outlives it", async (_, hold, beforeRemoval) => {
    await inAcceptance(PASS);
    await hold();
    const head = await mergedKept();
    const before = m.tip(FEATURE_BRANCH);
    await accept();
    // One commit, of its card alone, and the folder's card is the same.
    expect(m.parents(w.repo.main, FEATURE_BRANCH)).toEqual([before]);
    const changed = git("log", "-1", "--format=%s", "--name-only", FEATURE_BRANCH);
    expect(changed.trim().split(/\n+/)).toEqual(["STORY-1: accepted by the user", expect.stringContaining("STORY-1")]);
    expect(await w.read()).toEqual(onFeature());
    expect((await view()).status).toBe("Done");
    await expect(accept()).rejects.toThrow(ACCEPT_MESSAGES.accepted("STORY-1"));

    await beforeRemoval();
    await removeFolder();
    expect(m.treeExists()).toBe(false);
    expect(evidenceState(onFeature())).toMatchObject({ accepted: true, verified: true, checkedHead: head });
    expect((await view()).status).toBe("Done");
    expect(await unfinished()).toBeNull();
  });

  it("writes the knowledge the user keeps with it", async () => {
    await inAcceptance(PASS);
    await world.knowledgeWaits();
    lockFolder();
    await mergedKept();
    const before = m.tip(FEATURE_BRANCH);
    await accept(KEEP_NOTE);
    expect(m.parents(w.repo.main, FEATURE_BRANCH)).toEqual([before]);
    await removeFolder();
    expect(notes()).toContain(NOTE.note);
    expect(handInOf(onFeature())?.pending).toEqual([]);
    expect(evidenceState(onFeature())).toMatchObject({ accepted: true, verified: true });
    expect(onFeature().status).toBe("Done");
  });

  it("is Done once the folder is gone when its checks pass after the Accept", async () => {
    await inAcceptance(FAIL);
    lockFolder();
    const head = await mergedKept();
    await accept();
    expect(onFeature().status).toBe("Acceptance");
    await world.checksAre(PASS, head);
    for (let i = 0; i < 16; i++) await nextPoll();
    await removeFolder();
    for (let i = 0; i < 16; i++) await nextPoll();
    expect(evidenceState(onFeature())).toMatchObject({ accepted: true, verified: true });
    expect(onFeature().status).toBe("Done");
  });

  it("is committed where the feature's branch is checked out, whose files follow", async () => {
    await inAcceptance(PASS);
    await world.knowledgeWaits();
    lockFolder();
    await mergedKept();
    const tree = featureFolder();
    await writeFile(join(tree, "mine.txt"), "mine\n");
    await w.settle();
    await accept(KEEP_NOTE);
    expect(onFeature().status).toBe("Done");
    expect(parseCard(await w.repo.read(tree, "STORY-1"))).toEqual(onFeature());
    expect(await readFile(join(tree, "NOTES.md"), "utf8")).toContain(NOTE.note);
    expect(git("-C", tree, "status", "--porcelain").trim()).toBe("?? mine.txt");
  });

  it("says so when only the folder's card couldn't be written, and a second Accept finishes it", async () => {
    await inAcceptance(PASS);
    await world.knowledgeWaits();
    lockFolder();
    await mergedKept();
    await expect(accept(KEEP_NOTE, failing)).rejects.toThrow(
      `${ACCEPT_MESSAGES.savedInFeature("STORY-1")} The disk is away.`,
    );
    expect(evidenceState(onFeature()).accepted).toBe(true);
    expect(evidenceState(await w.read()).accepted).toBe(false);
    await accept(KEEP_NOTE, writeAtomic);
    expect(await w.read()).toEqual(onFeature());
    expect(onFeature().status).toBe("Done");
    expect(onFeature().history.filter((e) => e.field === "accepted")).toHaveLength(1);
    expect(notes().split(NOTE.note)).toHaveLength(2);
  });

  it("is refused with its reason when the feature's branch is gone: nothing is accepted", async () => {
    await inAcceptance(PASS);
    lockFolder();
    await mergedKept();
    git("branch", "-D", FEATURE_BRANCH);
    const card = await w.read();
    await expect(accept()).rejects.toThrow(ACCEPT_KNOWLEDGE_ERRORS.noBranch(FEATURE_BRANCH));
    expect(await w.read()).toEqual(card);
  });

  it("is refused while its card has changes where the feature's branch is checked out, which stay", async () => {
    await inAcceptance(PASS);
    lockFolder();
    await mergedKept();
    const tree = featureFolder();
    const edited = { ...onFeature(), title: "The user's own title" };
    await w.repo.write(tree, edited);
    const card = await w.read();
    const tip = m.tip(FEATURE_BRANCH);
    await expect(accept()).rejects.toThrow(ACCEPT_KNOWLEDGE_ERRORS.edited("STORY-1"));
    expect(parseCard(await w.repo.read(tree, "STORY-1"))).toEqual(edited);
    expect(await w.read()).toEqual(card);
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
  });

  it("can be finished from its folder when it was merged while in review", async () => {
    await m.start({ yaml: "checksWhere: ci\n" });
    await world.working();
    await w.moveOn("In Review");
    await world.checksAre(FAIL);
    await nextPoll();
    lockFolder();
    await mergedKept();
    expect(onFeature().status).toBe("In Review");
    await w.moveOn("Acceptance");
    await accept();
    await mark();
    await removeFolder();
    expect(evidenceState(onFeature())).toMatchObject({ accepted: true, verified: false });
    expect((await view()).status).toBe("Done");
    expect(await unfinished()).toBeNull();
  });
});
