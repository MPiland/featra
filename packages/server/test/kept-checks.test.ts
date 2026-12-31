/**
 * Checks run on this computer after a story's merge, while its folder is still there (BUG-145): a pass is saved in the
 * feature too, where it is of the work that was merged. The real checks run the project's own command.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceState, parseCard, type Card } from "@featra/work-format";
import { recordKept } from "../src/kept-evidence.ts";
import { keptAfterMerge } from "../src/kept-folder.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { ownedIn } from "../src/owned-card.ts";
import { localChecksWorld } from "./local-checks-world.ts";
import { FEATURE_BRANCH, mergeWorld } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const world = localChecksWorld(m);
const { accepted, mergedKept, onFeature, unfinished, view, checksIdle } = world;
/** STORY-1 accepted with failed checks and merged, its folder locked. Answers how its checks pass from now on. */
async function kept() {
  const fixed = join(w.repo.root, "fixed");
  const script = `process.exit(require("node:fs").existsSync(${JSON.stringify(fixed)}) ? 0 : 1);\n`;
  const checks = await accepted("node check.cjs", { script });
  await mergedKept();
  return async () => {
    await writeFile(fixed, "");
    await checks.rerun(w.repo.main, "STORY-1");
    await checksIdle();
    await w.settle();
    expect(await w.read()).toMatchObject({ status: "Done" });
    expect(evidenceState(await w.read()).verified).toBe(true);
  };
}
const noted = (card: Card) => ({ ...card, notes: "Checked" });
async function doneForGood() {
  expect(onFeature().status).toBe("Done");
  expect(await w.read()).toEqual(onFeature());
  await world.removeFolder();
  expect(await view()).toMatchObject({ status: "Done", evidence: { accepted: true, verified: true } });
  expect(await unfinished()).toBeNull();
}

describe("checks that pass here after the merge, while the story's folder is still there (BUG-145)", () => {
  it("are saved in its feature too, with what was committed there since", async () => {
    const pass = await kept();
    const note = { ...onFeature(), notes: "A teammate's note" };
    await w.repo.commitOn(FEATURE_BRANCH, (tree) => w.repo.write(tree, note), "Edit the card");
    await w.settle();
    await pass();
    expect(onFeature().notes).toBe("A teammate's note");
    await doneForGood();
  });

  it("are saved where the feature is checked out", async () => {
    const pass = await kept();
    const tree = world.featureFolder();
    await pass();
    expect(w.repo.git(tree, "status", "--porcelain").trim()).toBe("");
    await doneForGood();
  });

  it("stay on the card in its folder when they can't be, and nothing of the user's is touched", async () => {
    const pass = await kept();
    const tree = world.featureFolder();
    const tip = m.tip(FEATURE_BRANCH);
    const mine = { ...onFeature(), title: "The user's own title" };
    await w.repo.write(tree, mine);
    await pass();
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
    expect(parseCard(await w.repo.read(tree, "STORY-1"))).toEqual(mine);
    expect(m.logs.join("\n")).toContain("STORY-1's checks are saved in its own folder only.");
  });

  it("are said to be in the feature, not only in the folder, when the folder can't be written", async () => {
    await kept();
    const scan = (await w.watches.scan(w.repo.main))!;
    const landed = keptAfterMerge(ownedIn(scan, "STORY-1")!)!;
    const unwritable = { ...landed, file: join(w.tree, "gone", "STORY-1.md") };
    const logs: string[] = [];
    const deps = { git: createMergeGit(), log: (line: string) => void logs.push(line) };
    const save = recordKept(deps, scan, unwritable, await w.read(), noted, false);
    await expect(save).rejects.toThrow("STORY-1's checks are saved in its feature, but not in its own folder.");
    expect(onFeature().notes).toBe("Checked");
    expect(logs).toEqual([]);
  });
});
