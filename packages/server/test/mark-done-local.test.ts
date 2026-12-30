/**
 * BUG-133 where checks run on this computer: the folder of a story merged on GitHub goes with its merge, so checks that
 * hadn't passed can't run any more, and the user finishes it. The real checks run the project's own command.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceState, isMerged, MARK_DONE_MESSAGES, UNVERIFIED_WHY } from "@featra/work-format";
import { acceptedWorld } from "./accepted-world.ts";
import { markDoneWorld } from "./mark-done-world.ts";
import { mergeWorld } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const { nextPoll, accept, working, mergedOnGithub, onFeature, unfinished } = acceptedWorld(m);
const { services, view, gap, mark, checksIdle } = markDoneWorld(m);
const offers = (why: string) => ({ step: "verified", text: `Not verified: ${why}.`, action: "mark-done" });

/** STORY-1 accepted with its checks run here by `command`, if any. */
async function accepted(command: string | null) {
  await m.start({ yaml: `checksWhere: local\n${command === null ? "" : `checkCommand: ${command}\n`}` });
  await working();
  if (command !== null) await writeFile(join(w.tree, "check.cjs"), "process.exit(1);\n");
  w.repo.commit(w.tree, "Add the check");
  await w.settings.set(w.repo.main, { confirm: ["command"] });
  services(command !== null);
  await checksIdle();
  await w.moveOn("In Review");
  await checksIdle();
  await w.moveOn("Acceptance");
  await checksIdle();
  await accept();
}
async function merged() {
  await mergedOnGithub();
  await nextPoll();
  await checksIdle();
  expect(isMerged(onFeature())).toBe(true);
  expect(onFeature().status).toBe("Acceptance");
  expect(m.treeExists()).toBe(false);
}
async function doneFor(why: string) {
  const card = onFeature();
  expect(card.status).toBe("Done");
  expect(evidenceState(card)).toMatchObject({ accepted: true, verified: false });
  expect(card.history.findLast((e) => e.field === "done-anyway")).toMatchObject({ to: why, by: "user" });
  expect((await view()).gaps).toEqual([
    { step: "verified", text: `Not verified: ${why}. You marked it done anyway.`, action: null },
  ]);
  expect(await unfinished()).toBeNull();
}

describe("a story merged on GitHub before its checks passed on this computer", () => {
  it("says they can't run any more, and is marked done by the user", async () => {
    await accepted(null);
    expect((await gap())?.action).not.toBe("mark-done");
    await expect(mark()).rejects.toThrow(MARK_DONE_MESSAGES.notMerged("STORY-1"));
    await merged();
    expect(await gap()).toEqual(offers(UNVERIFIED_WHY.cantRun));
    await mark();
    await doneFor(UNVERIFIED_WHY.cantRun);
  });

  it("says they failed the last time, also after a restart, and is marked done by the user", async () => {
    await accepted("node check.cjs");
    expect(evidenceState(await w.read()).verified).toBe(false);
    await merged();
    expect(await gap()).toEqual(offers(UNVERIFIED_WHY.failed));
    services();
    expect(await gap()).toEqual(offers(UNVERIFIED_WHY.failed));
    await mark();
    await doneFor(UNVERIFIED_WHY.failed);
  });

  it("offers nothing while its folder is still there, where they can run, and does once it is gone", async () => {
    await accepted(null);
    w.repo.git(w.repo.main, "worktree", "lock", w.tree);
    await mergedOnGithub();
    await nextPoll();
    expect(m.treeExists()).toBe(true);
    expect(isMerged(onFeature())).toBe(true);
    expect((await gap())?.action).not.toBe("mark-done");
    await expect(mark()).rejects.toThrow(MARK_DONE_MESSAGES.notOver("STORY-1"));
    expect(onFeature().status).toBe("Acceptance");
    w.repo.git(w.repo.main, "worktree", "unlock", w.tree);
    w.repo.git(w.repo.main, "worktree", "remove", "--force", w.tree);
    await w.settle();
    expect(await gap()).toEqual(offers(UNVERIFIED_WHY.cantRun));
    await mark();
    await doneFor(UNVERIFIED_WHY.cantRun);
  });
});
