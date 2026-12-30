/**
 * BUG-133: a story is marked done anyway while something else changes: its feature's branch is checked out or its card
 * edited as the mark is written, or CI passed for what was merged while the story's branch here has a later commit.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceState, isMerged, MARK_DONE_MESSAGES, parseCard } from "@featra/work-format";
import { acceptedWorld, FAIL, OFFLINE, PASS } from "./accepted-world.ts";
import { markDoneWorld } from "./mark-done-world.ts";
import { FEATURE_BRANCH, mergeWorld } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const { nextPoll, accept, checksAre, inAcceptance, mergedOnGithub, onFeature } = acceptedWorld(m);
const { mark, beforeWrite } = markDoneWorld(m);

/** STORY-1 accepted and merged on GitHub though its checks failed; `before` that, what happens while GitHub is away. */
async function merged(before?: () => Promise<void>) {
  await inAcceptance(FAIL);
  await accept();
  await w.gh.change((s) => void (s.viewFails = OFFLINE));
  await before?.();
  const head = await mergedOnGithub();
  await w.gh.change((s) => void delete s.viewFails);
  await nextPoll();
  expect(isMerged(onFeature())).toBe(true);
  expect(onFeature().status).toBe("Acceptance");
  return head;
}
/** The feature's branch checked out in a folder of its own. */
function checkedOut() {
  const tree = join(w.repo.root, "feature");
  w.repo.git(w.repo.main, "worktree", "add", "-q", tree, FEATURE_BRANCH);
  return tree;
}

describe("marking a merged story done while something else changes", () => {
  it("writes it in the folder where the feature's branch was just checked out", async () => {
    await merged();
    const tip = m.tip(FEATURE_BRANCH);
    let tree = "";
    beforeWrite(() => (tree = checkedOut()));
    await mark();
    const card = parseCard(await w.repo.read(tree, "STORY-1"));
    expect(card.status).toBe("Done");
    expect(card.history.filter((e) => e.field === "done-anyway")).toHaveLength(1);
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
  });

  it("is refused when its card there was just moved back, which stays", async () => {
    await merged();
    const tree = checkedOut();
    const back = { ...onFeature(), status: "In Progress" };
    beforeWrite(() => w.repo.write(tree, back));
    await expect(mark()).rejects.toThrow(MARK_DONE_MESSAGES.readOnly);
    expect(parseCard(await w.repo.read(tree, "STORY-1"))).toEqual(back);
  });

  it("is Verified by CI's pass for what was merged though its branch here has a commit never sent", async () => {
    const head = await merged(async () => {
      w.repo.git(w.repo.main, "worktree", "lock", w.tree);
      await writeFile(join(w.tree, "late.txt"), "story\n");
      w.repo.commit(w.tree, "Never sent");
    });
    expect(m.treeExists()).toBe(true);
    await checksAre(PASS, head);
    await mark();
    const card = await w.read();
    expect(evidenceState(card)).toMatchObject({ verified: true, checkedHead: head });
    expect(card.history.some((e) => e.field === "done-anyway")).toBe(false);
  });
});
