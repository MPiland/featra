/**
 * When "Mark done anyway" (BUG-133) writes nothing: the feature's copy of the card can't take it, as the story's folder
 * outlived the merge and has the user's Accept alone (BUG-136), that copy can't be read, or Featra closed meanwhile.
 */
import { rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceState, isMerged, MARK_DONE_MESSAGES, UNVERIFIED_WHY } from "@featra/work-format";
import { ownedIn } from "../src/card-actions.ts";
import { forgetFolder } from "../src/folder-missing.ts";
import { acceptedWorld, FAIL } from "./accepted-world.ts";
import { gate } from "./gate.ts";
import { markDoneWorld } from "./mark-done-world.ts";
import { FEATURE_BRANCH, mergeWorld } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const { nextPoll, accept, inAcceptance, mergedOnGithub, onFeature } = acceptedWorld(m);
const { services, gap, mark } = markDoneWorld(m);

const git = (...args: string[]): string => w.repo.git(w.repo.main, ...args);
/** What the user is told when a mark is refused; empty when it isn't. */
const refusalOf = (marking: Promise<unknown>) =>
  marking.then(
    () => "",
    (err: Error) => err.message,
  );
const owned = async () => ownedIn(await w.watches.scan(w.repo.main), "STORY-1");

describe("marking a merged story done", () => {
  it.each<[string, () => unknown, () => unknown]>([
    ["is locked", () => git("worktree", "lock", w.tree), () => git("worktree", "unlock", w.tree)],
    ["has a file of the user's", () => writeFile(join(w.tree, "mine.txt"), "mine\n"), () => {}],
  ])(
    "is refused while its folder, which %s, alone has the Accept, and works the way it says",
    async (_, hold, free) => {
      await inAcceptance(FAIL);
      await hold();
      await mergedOnGithub();
      await nextPoll();
      await accept();
      expect(m.treeExists()).toBe(true);
      expect(isMerged(onFeature())).toBe(true);
      expect(evidenceState(onFeature()).accepted).toBe(false);

      const { root } = (await owned())!;
      const card = await w.read();
      const tip = m.tip(FEATURE_BRANCH);
      expect(await refusalOf(mark())).toBe(MARK_DONE_MESSAGES.folder("STORY-1", resolve(root!), forgetFolder(root!)));
      expect(await w.read()).toEqual(card);
      expect(m.tip(FEATURE_BRANCH)).toBe(tip);

      // The user follows it: the folder deleted, then the command.
      free();
      await rm(w.tree, { recursive: true });
      git("worktree", "remove", w.tree);
      await w.settle();
      expect(m.treeExists()).toBe(false);
      await accept();
      expect((await gap())?.action).toBe("mark-done");
      await mark();
      expect(onFeature().status).toBe("Done");
      expect(onFeature().history.at(-2)).toMatchObject({
        field: "done-anyway",
        to: UNVERIFIED_WHY.prFailed,
        by: "user",
      });
    },
  );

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
    marks.close();
    w.watches.scan = (dir) => (late++, scan(dir));
    w.watches.read = (dir) => (late++, read(dir));
    answer.open();
    expect(await refusal).toBe(MARK_DONE_MESSAGES.closing("STORY-1"));
    expect(late).toBe(0);
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
  });
});
