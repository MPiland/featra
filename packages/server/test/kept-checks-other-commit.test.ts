/**
 * Which checks of a merged story's kept folder count (BUG-145): only those of a commit that holds all that was merged.
 * Any other would call the feature Verified, and Done, for work it doesn't have. The real checks run the project's own
 * command, which here passes only in a folder that has `fix.txt`.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { changeId, evidenceState, UNVERIFIED_WHY, type Card } from "@featra/work-format";
import { GAP_COPY } from "@featra/work-format/evidence-ladder";
import { whyUncounted } from "../src/merged-run.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { ownedIn } from "../src/owned-card.ts";
import { KEEP_NOTE, NOTE } from "./accepted-world.ts";
import { keptFolderWorld } from "./kept-folder-world.ts";
import { localChecksWorld, type LocalOptions } from "./local-checks-world.ts";
import { MERGES, type MergeKind } from "./merge-outside.ts";
import { FEATURE_BRANCH, mergeWorld, STORY_BRANCH } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const world = localChecksWorld(m);
const { accepted, mergedKept, onFeature, view } = world;
const { handsIn, inbox } = keptFolderWorld(m);

const script = `process.exit(require("node:fs").existsSync("fix.txt") ? 0 : 1);\n`;
const git = (...args: string[]) => w.repo.git(w.tree, ...args).trim();
const fix = () => writeFile(join(w.tree, "fix.txt"), "fixed\n");
const commitFix = async () => {
  await fix();
  git("add", "fix.txt");
  git("commit", "-q", "-m", "Fix it");
};
const verified = (card: Card) => evidenceState(card).verified;

/**
 * STORY-1 merged as `kind` with failed checks, its folder kept. Answers a run of its checks there, which passes unless it
 * says otherwise.
 */
async function kept(kind: MergeKind = "merge", options: LocalOptions = {}) {
  const checks = await accepted("node check.cjs", { script, ...options });
  await mergedKept(kind);
  return async (passes = true) => {
    await w.settle();
    await checks.rerun(w.repo.main, "STORY-1");
    await world.checksIdle();
    await w.settle();
    expect((await view()).checks?.last?.passed).toBe(passes);
  };
}
/** Both cards' stage and whether they are Verified, and why the last run wasn't saved, as the card and the log say it. */
async function outcome() {
  const said = (await view()).checks?.note ?? null;
  const cards = [onFeature(), await w.read()].map((card) => [card.status, verified(card)]);
  const logged = m.logs.findLast((line) => line.includes("weren't saved")) ?? null;
  return { cards, said, logged: said && logged };
}
const twice = (...card: [string, boolean]) => [card, card];
/** The run isn't on either card, and STORY-1's card says why. */
const notCounted = (why: string) => ({
  cards: twice("Acceptance", false),
  said: `Not saved on the card: ${why}.`,
  logged: expect.stringContaining(`STORY-1's checks weren't saved: ${why}.`),
});
const COUNTED = { cards: twice("Done", true), said: null, logged: null };
const OTHER = "this folder's commit isn't the one that was merged";

describe("checks that pass in the folder on a commit that wasn't merged", () => {
  it.each<MergeKind>(["merge", "squash", "rebase"])("don't make the feature's story Done after a %s", async (kind) => {
    const run = await kept(kind);
    await commitFix();
    await run();
    expect(await outcome()).toEqual(notCounted(OTHER));
    expect(await world.unfinished()).not.toBeNull();
  });

  it("don't after the user accepts it then", async () => {
    const run = await kept("merge", { accept: false });
    await commitFix();
    await run();
    await world.accept();
    expect(evidenceState(onFeature()).accepted).toBe(true);
    expect(await outcome()).toEqual(notCounted(OTHER));
    expect((await world.gap())?.text).toBe(GAP_COPY.checksUncounted);
  });

  it("don't when it is then marked done anyway, which says so", async () => {
    const run = await kept();
    await commitFix();
    await run();
    expect(await world.gap()).toEqual({
      step: "verified",
      text: GAP_COPY.checksUncounted,
      action: "mark-done",
    });
    await world.mark();
    for (const card of [onFeature(), await w.read()]) {
      expect([card.status, verified(card)]).toEqual(["Done", false]);
      expect(card.history.findLast((e) => e.field === "done-anyway")?.to).toBe(UNVERIFIED_WHY.mergedNotPassed);
    }
  });

  it("don't when its knowledge is then reviewed", async () => {
    const run = await kept();
    await handsIn("inbox", [NOTE]);
    await commitFix();
    await run();
    await inbox().approve(w.repo.main, "STORY-1", KEEP_NOTE);
    await w.settle();
    expect(onFeature().extra.knowledge).toMatchObject({ written: [{ id: changeId(NOTE) }] });
    expect(await outcome()).toEqual(notCounted(OTHER));
  });

  it("don't when the folder is back at an older commit than the last one merged", async () => {
    const work = async () => {
      await commitFix();
      git("rm", "-q", "fix.txt");
      git("commit", "-q", "-m", "Break it");
    };
    const run = await kept("merge", { work });
    git("reset", "-q", "--soft", "HEAD~1");
    git("checkout", "-q", "HEAD", "--", "fix.txt");
    expect(w.repo.git(w.repo.main, "branch", "--contains", git("rev-parse", "HEAD"))).toContain(FEATURE_BRANCH);
    await run();
    expect(await outcome()).toEqual(notCounted(OTHER));
  });

  it("don't with changes that aren't committed", async () => {
    const run = await kept();
    await fix();
    await run();
    expect(await outcome()).toEqual(notCounted("the folder had changes that weren't committed"));
  });

  it("don't while GitHub can't say what was merged", async () => {
    const run = await kept();
    await commitFix();
    await w.gh.change((s) => void (s.viewFails = "error connecting to api.github.com"));
    await run();
    expect(await outcome()).toEqual(notCounted("Featra couldn't tell whether this folder's commit was merged"));
  });
});

describe("checks in the folder on a commit that has all that was merged", () => {
  it.each<MergeKind>(["merge", "squash", "rebase"])("count at what a %s merged", async (kind) => {
    const run = await kept(kind, { script: "process.exit(require('node:fs').existsSync('../fixed') ? 0 : 1);\n" });
    await writeFile(join(w.tree, "..", "fixed"), "");
    await run();
    expect(await outcome()).toEqual(COUNTED);
  });

  it("count where only a card was committed since", async () => {
    const run = await kept("merge", { script: "process.exit(require('node:fs').existsSync('../fixed') ? 0 : 1);\n" });
    await writeFile(join(w.tree, "..", "fixed"), "");
    git("add", ".featra");
    git("commit", "-q", "-m", "Save the card");
    await run();
    expect(await outcome()).toEqual(COUNTED);
  });

  it("count for a fix that was merged later", async () => {
    const run = await kept();
    await commitFix();
    await run();
    expect(await outcome()).toEqual(notCounted(OTHER));
    git("push", "-q", w.remote, `HEAD:refs/heads/${STORY_BRANCH}`);
    MERGES.merge(w.repo.git, w.remote);
    w.repo.git(w.repo.main, "fetch", "-q", w.remote, FEATURE_BRANCH);
    const theirs = w.repo.git(w.repo.main, "rev-parse", "FETCH_HEAD").trim();
    await w.repo.commitOn(
      FEATURE_BRANCH,
      async (tree) => void w.repo.git(tree, "merge", "-q", "--no-edit", theirs),
      "x",
    );
    await run();
    expect(await outcome()).toEqual(COUNTED);
  });

  it("count where the folder was brought to the feature after a squash", async () => {
    const run = await kept("squash");
    const mergeSha = w.repo.git(w.remote, "rev-parse", FEATURE_BRANCH).trim();
    await w.gh.change((s) => void (s.prs[0]!.mergeSha = mergeSha));
    await w.repo.commitOn(FEATURE_BRANCH, (tree) => writeFile(join(tree, "fix.txt"), "fixed\n"), "Fix it there");
    const card = await w.read();
    git("reset", "-q", "--hard", FEATURE_BRANCH);
    await w.repo.write(w.tree, card);
    await run();
    expect(await outcome()).toEqual(COUNTED);
  });
});

it("tells what Featra merged by itself, without a PR", async () => {
  await m.start({ remote: false });
  await m.verified("Acceptance");
  world.lockFolder();
  const older = git("rev-parse", "HEAD~1");
  const merged = git("rev-parse", "HEAD");
  await m.merges.merge(w.repo.main, "STORY-1");
  await w.settle();
  const scan = (await w.watches.scan(w.repo.main))!;
  const { owned } = ownedIn(scan, "STORY-1")!;
  const why = (commit: string) =>
    whyUncounted({ git: createMergeGit() }, w.repo.main, scan, owned, { commit, clean: true });
  expect(await why(merged)).toBeNull();
  expect(await why(older)).toBe(OTHER);
  await commitFix();
  expect(await why(git("rev-parse", "HEAD"))).toBe(OTHER);
});
