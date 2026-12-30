/**
 * BUG-135: a story whose PR someone merged on GitHub before the user accepted it is accepted afterwards, wherever its
 * feature's branch is. The real acceptance, PRs, poller, merge, Mark done anyway, scanner and card lane on a real
 * repository and bare remote; `gh`, the clock and the chats are stood in for.
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACCEPT_MESSAGES,
  changeId,
  evidenceState,
  handInOf,
  isMerged,
  nextHandIn,
  parseCard,
  UNVERIFIED_WHY,
  withHandIn,
  type KnowledgeChange,
} from "@featra/work-format";
import { acceptedWorld, FAIL, PASS, RUNNING } from "./accepted-world.ts";
import { markDoneWorld } from "./mark-done-world.ts";
import { FEATURE_BRANCH, mergeWorld } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const { nextPoll, accept, checksAre, inAcceptance, mergedOnGithub, onFeature, unfinished } = acceptedWorld(m);
const { view, gap, mark } = markDoneWorld(m);

/** STORY-1 merged on GitHub with CI saying `checks` of it, waiting for the user's Accept. */
async function merged(checks: unknown[]) {
  await inAcceptance(checks);
  const head = await mergedOnGithub();
  await nextPoll();
  expect(isMerged(onFeature())).toBe(true);
  expect(onFeature().status).toBe("Acceptance");
  expect(evidenceState(onFeature()).accepted).toBe(false);
  return head;
}
const note = { kind: "note", topic: "Focus", note: "The composer takes focus back." } satisfies KnowledgeChange;
/** What STORY-1's session learned waits for the user's Accept. */
async function knowledgeWaits() {
  const pending = [{ id: changeId(note), change: note, markers: [], removed: [] }];
  await w.repo.write(w.tree, withHandIn(await w.read(), nextHandIn(null, "pending", pending)));
}
const offered = async () => {
  const card = await view();
  return [card.awaiting, card.acceptOnBranch, card.gaps.find((g) => g.step === "accepted")?.action];
};

describe("a story merged on GitHub before the user accepted it", () => {
  it("is offered for Accept from anywhere, and is Done by it when its checks passed for what was merged", async () => {
    const head = await merged(PASS);
    expect(m.treeExists()).toBe(false);
    expect(await offered()).toEqual([true, true, "accept"]);
    expect(await unfinished()).not.toBeNull();
    const before = m.tip(FEATURE_BRANCH);
    await accept();
    expect(evidenceState(onFeature())).toMatchObject({ accepted: true, verified: true, checkedHead: head });
    expect(onFeature().status).toBe("Done");
    expect(await unfinished()).toBeNull();
    // One commit, of its card alone.
    expect(m.parents(w.repo.main, FEATURE_BRANCH)).toEqual([before]);
    const changed = w.repo.git(w.repo.main, "log", "-1", "--format=%s", "--name-only", FEATURE_BRANCH);
    expect(changed.trim().split(/\n+/)).toEqual([
      "STORY-1: accepted by the user",
      expect.stringContaining("STORY-1-card.md"),
    ]);
    await expect(accept()).rejects.toThrow(ACCEPT_MESSAGES.accepted("STORY-1"));
  });

  it("waits accepted while its checks still run, and is Done by itself once they pass", async () => {
    const head = await merged(RUNNING);
    await accept();
    expect(evidenceState(onFeature())).toMatchObject({ accepted: true, verified: false });
    expect(onFeature().status).toBe("Acceptance");
    expect((await gap())?.action).not.toBe("mark-done");
    await checksAre(PASS, head);
    for (let i = 0; i < 5; i++) await nextPoll();
    expect(onFeature().status).toBe("Done");
    expect(await unfinished()).toBeNull();
  });

  it("is marked done by the user once accepted, when its checks failed", async () => {
    await merged(FAIL);
    expect((await gap())?.action).not.toBe("mark-done");
    await accept();
    expect(onFeature().status).toBe("Acceptance");
    expect(await gap()).toMatchObject({ text: `Not verified: ${UNVERIFIED_WHY.prFailed}.`, action: "mark-done" });
    await mark();
    expect(onFeature().status).toBe("Done");
    expect(evidenceState(onFeature())).toMatchObject({ accepted: true, verified: false });
    expect(await unfinished()).toBeNull();
  });

  it("writes the knowledge changes the user keeps with it, and stays Verified for what was merged", async () => {
    await inAcceptance(PASS);
    await knowledgeWaits();
    const head = await mergedOnGithub();
    await nextPoll();
    expect(await offered()).toEqual([true, true, "accept"]);
    await accept([{ id: changeId(note), keep: true }]);
    expect(w.repo.git(w.repo.main, "show", `${FEATURE_BRANCH}:NOTES.md`)).toContain("The composer takes focus back.");
    expect(handInOf(onFeature())?.pending).toEqual([]);
    expect(evidenceState(onFeature())).toMatchObject({ accepted: true, verified: true, checkedHead: head });
    expect(onFeature().status).toBe("Done");
  });

  it("is accepted in the folder that has its feature's branch, when one does", async () => {
    await merged(PASS);
    const tree = join(w.repo.root, "feature");
    w.repo.git(w.repo.main, "worktree", "add", "-q", tree, FEATURE_BRANCH);
    const tip = m.tip(FEATURE_BRANCH);
    await writeFile(join(tree, "mine.txt"), "mine\n");
    await w.settle();
    await accept();
    expect(parseCard(await w.repo.read(tree, "STORY-1")).status).toBe("Done");
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
    expect(await readFile(join(tree, "mine.txt"), "utf8")).toBe("mine\n");
  });

  it("commits the knowledge the user keeps alone where its feature's branch is checked out", async () => {
    await inAcceptance(PASS);
    await knowledgeWaits();
    await mergedOnGithub();
    await nextPoll();
    const tree = join(w.repo.root, "feature");
    w.repo.git(w.repo.main, "worktree", "add", "-q", tree, FEATURE_BRANCH);
    const before = m.tip(FEATURE_BRANCH);
    await writeFile(join(tree, "mine.txt"), "mine\n");
    await w.settle();
    await accept([{ id: changeId(note), keep: true }]);
    expect(m.parents(w.repo.main, FEATURE_BRANCH)).toEqual([before]);
    expect(w.repo.git(w.repo.main, "show", `${FEATURE_BRANCH}:NOTES.md`)).toContain(note.note);
    expect(w.repo.git(w.repo.main, "show", "--format=", "--name-only", FEATURE_BRANCH)).not.toContain("mine.txt");
    expect(await readFile(join(tree, "NOTES.md"), "utf8")).toContain(note.note);
    expect(await readFile(join(tree, "mine.txt"), "utf8")).toBe("mine\n");
    const card = parseCard(await w.repo.read(tree, "STORY-1"));
    expect(card.status).toBe("Done");
    expect(evidenceState(card)).toMatchObject({ accepted: true, verified: true });
    expect(handInOf(card)?.pending).toEqual([]);
  });
});
