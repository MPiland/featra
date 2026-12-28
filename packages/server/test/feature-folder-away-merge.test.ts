/**
 * BUG-125: a story merges on GitHub into a feature whose own folder is missing, so its card can't be saved there. The
 * user is told the command that has git forget the folder, as it is theirs to run; the Dev Lead, who has a shell, is
 * told to ask them. The real merge, auto-merge, settle, watches and git on a real repository; only the chats, GitHub
 * and the clock are faked.
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { isMerged } from "@featra/work-format";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { missing, missingForAgent } from "./missing-folder.ts";
import { FEATURE_BRANCH, LEAD } from "./story-merge-world.ts";

const { m, w, autoMerge, proven, onFeature, settled, stopAll } = autoMergeWorld();
afterEach(stopAll);
const ID = "STORY-1";

/** STORY-1, ready to merge on GitHub, and its feature checked out in a folder of its own; `lose` deletes that folder. */
async function apart() {
  await m.start();
  await proven();
  const folder = join(w.repo.root, "away");
  w.repo.git(w.repo.main, "worktree", "add", "-q", folder, FEATURE_BRANCH);
  await w.settle();
  return { folder, lose: () => rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }) };
}

/** Deletes the folder while the merge runs. */
const loseMidMerge = (lose: () => Promise<void>) => {
  m.onRetire = async () => {
    m.onRetire = undefined;
    await lose();
  };
};

describe("a story merged into a feature whose folder is missing", () => {
  it("tells the user the command", async () => {
    const { folder, lose } = await apart();
    loseMidMerge(lose);
    const { remains } = await m.merges.merge(w.repo.main, ID);
    expect(remains).toEqual([missing(folder)]);
    expect(isMerged(onFeature())).toBe(false);
  });

  it("tells the Dev Lead who asked for the merge to ask the user", async () => {
    const { folder, lose } = await apart();
    loseMidMerge(lose);
    await m.requests.request(w.repo.main, { story: ID }, LEAD);
    m.answer(true);
    const summary = `${FEATURE_BRANCH}. ${missingForAgent(folder)}`;
    expect(await m.noticed(1)).toEqual([{ chat: LEAD, notice: { story: ID, outcome: "merged", summary } }]);
  });

  it("tells the Dev Lead of a story that merged on its own to ask the user", async () => {
    const { folder, lose } = await apart();
    loseMidMerge(lose);
    await settled(autoMerge());
    const summary = `${FEATURE_BRANCH}, on its own. ${missingForAgent(folder)}`;
    expect(m.notices).toEqual([{ chat: LEAD, notice: { story: ID, outcome: "merged", summary } }]);
  });
});
