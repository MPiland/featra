/**
 * A story whose checks passed here, then someone changed its branch on GitHub before it was merged (BUG-152): "Update
 * branch" brings in the feature, which changes nothing of the story, so its pass still counts. Whether that is all it
 * did is worked out with git, from commits this computer doesn't have until then.
 */
import { appendFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceState } from "@featra/work-format";
import { GAP_COPY } from "@featra/work-format/evidence-ladder";
import type { GitOptions } from "../src/git-run.ts";
import { runGit } from "../src/git-run.ts";
import { FAIL, PASS } from "./accepted-world.ts";
import { mergeOn } from "./bare-remote.ts";
import { localChecksWorld, STAYED_DONE } from "./local-checks-world.ts";
import type { MergeKind } from "./merge-outside.ts";
import { FEATURE_BRANCH, mergeWorld, STORY_BRANCH } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;
const world = localChecksWorld(m);
const { done, onTheWay } = world;

const KINDS: MergeKind[] = ["merge", "squash", "rebase"];
const BACK = [true, "Acceptance", false, 2];
const git = (cwd: string, ...args: string[]) => w.repo.git(cwd, ...args).trim();

/** The feature on GitHub gets `file` from someone else. */
async function featureMoves(file = "other.txt", text = "other\n") {
  await m.onFeature(file, text);
  git(w.repo.main, "push", "-q", w.remote, `${FEATURE_BRANCH}:${FEATURE_BRANCH}`);
}
/** GitHub's Update branch button on STORY-1's PR; the head it then has. */
const updateBranch = () => mergeOn(w.repo.git, w.remote, STORY_BRANCH, FEATURE_BRANCH);

/** Someone does `work` on STORY-1's branch in a clone of their own, and pushes it; the head it then has. */
async function elsewhere(work: (tree: string) => unknown) {
  const tree = join(w.repo.root, "clone");
  git(w.repo.main, "clone", "-q", "-b", STORY_BRANCH, w.remote, tree);
  await work(tree);
  git(tree, "push", "-q", "origin", `HEAD:${STORY_BRANCH}`);
  return git(tree, "rev-parse", "HEAD");
}
const save = (tree: string, message: string) => {
  git(tree, "add", "-A");
  git(tree, "commit", "-q", "-m", message);
};
/** Someone writes on STORY-1's card, and commits that alone. */
const cardOnly = async (tree: string) => {
  const [card = ""] = git(tree, "ls-files", ".featra/cards/STORY-1*").split("\n");
  await appendFile(join(tree, card), "\nSeen.\n");
  save(tree, "Write on the card");
};
/** Who merges: git asks for a name even before a merge that it doesn't commit, and CI's computers have none set. */
const SOMEONE = ["-c", "user.name=Someone", "-c", "user.email=someone@example.invalid"];
/** Merges `ref` in `tree`, changes `file` before it is committed, and commits it as git words a clean merge. */
const mergeWith = async (tree: string, ref: string, file: string) => {
  // It may stop on a conflict, but the merge must have begun: only then is what is committed next a merge.
  await runGit("git", tree, [...SOMEONE, "merge", "-q", "--no-commit", "--no-ff", ref]);
  git(tree, "rev-parse", "--verify", "MERGE_HEAD");
  await writeFile(join(tree, file), "by hand\n");
  save(tree, `Merge branch '${FEATURE_BRANCH}' into ${STORY_BRANCH}`);
};

/** STORY-1's PR is merged on GitHub as `kind`, which says with which commit, and Featra sees it. */
const merged = (kind: MergeKind = "merge") => world.mergedSeen(kind, true);

describe("a story whose branch was updated on GitHub after its checks passed", () => {
  it.each(KINDS)("stays Done after a %s", async (kind) => {
    await done();
    await featureMoves();
    updateBranch();
    await merged(kind);
    expect(onTheWay()).toEqual(STAYED_DONE);
  });

  it("stays Done when that was done twice, with a commit of cards alone between", async () => {
    await done();
    await featureMoves();
    updateBranch();
    await elsewhere(cardOnly);
    await featureMoves("third.txt");
    updateBranch();
    await merged();
    expect(onTheWay()).toEqual(STAYED_DONE);
  });

  it("isn't Done when a conflict was resolved by hand", async () => {
    await done();
    await featureMoves("work.txt");
    await elsewhere((tree) => mergeWith(tree, `origin/${FEATURE_BRANCH}`, "work.txt"));
    await merged();
    expect(onTheWay()).toEqual(BACK);
    expect((await world.gap())?.text).toBe(GAP_COPY.checksUncounted);
  });

  it.each(KINDS)("isn't Done when the update had another change in it, after a %s", async (kind) => {
    await done();
    await featureMoves();
    await elsewhere((tree) => mergeWith(tree, `origin/${FEATURE_BRANCH}`, "slipped.txt"));
    await merged(kind);
    expect(onTheWay()).toEqual(BACK);
  });

  it("isn't Done when another branch than its feature's was merged into it", async () => {
    await done();
    await elsewhere(async (tree) => {
      git(tree, "switch", "-q", "-c", "another", `origin/${FEATURE_BRANCH}`);
      await writeFile(join(tree, "another.txt"), "another\n");
      save(tree, "Another branch's work");
      git(tree, "switch", "-q", STORY_BRANCH);
      git(tree, "merge", "-q", "--no-ff", "--no-edit", "another");
    });
    await merged();
    expect(onTheWay()).toEqual(BACK);
  });

  it("isn't Done when git is too old to tell", async () => {
    await done();
    await featureMoves();
    updateBranch();
    m.gitRun = async (command, root, args, options) =>
      args[0] === "merge-tree"
        ? { code: 129, stdout: "", stderr: "usage: git merge-tree <base-tree> <branch1> <branch2>" }
        : runGit(command, root, args, options);
    await merged("squash");
    expect(onTheWay()).toEqual(BACK);
  });

  it("counts a pass in the folder that outlived the merge", async () => {
    const script = "process.exit(require('node:fs').existsSync('../fixed') ? 0 : 1);\n";
    const checks = await world.accepted("node check.cjs", { script });
    await featureMoves();
    updateBranch();
    await world.mergedKept("squash");
    await writeFile(join(w.tree, "..", "fixed"), "");
    await checks.rerun(w.repo.main, "STORY-1");
    await world.checksIdle();
    await w.settle();
    expect(onTheWay()).toEqual([true, "Done", true, 1]);
  });
});

it("takes CI's own word for a branch updated on GitHub, when CI checks the story", async () => {
  await world.inAcceptance(PASS);
  await world.accept();
  await featureMoves();
  const head = updateBranch();
  await world.checksAre(FAIL, head);
  await merged();
  expect(onTheWay()).toEqual(BACK);
});

describe("a story whose card alone was committed elsewhere after its checks passed", () => {
  it.each(KINDS)("stays Done after a %s", async (kind) => {
    await done();
    await elsewhere(cardOnly);
    await merged(kind);
    expect(onTheWay()).toEqual(STAYED_DONE);
  });

  it("isn't Done when GitHub doesn't give that commit, which it isn't asked for without end", async () => {
    await done();
    const head = await elsewhere(cardOnly);
    const asked: (GitOptions | undefined)[] = [];
    m.gitRun = async (command, root, args, options) => {
      if (!args.includes("fetch") || args.at(-1) !== head) return runGit(command, root, args, options);
      asked.push(options);
      return { code: 128, stdout: "", stderr: "fatal: unable to access" };
    };
    await merged("squash");
    expect(onTheWay()).toEqual(BACK);
    expect(evidenceState(world.onFeature()).accepted).toBe(true);
    expect(asked).toHaveLength(1);
    expect(asked[0]?.signal).toBeInstanceOf(AbortSignal);
  });
});
