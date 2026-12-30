/**
 * BUG-124: what is in the way when Create PR brings back a feature that main reverted. Every branch stays as it was, it
 * is said, and the next click goes on from there. Real feature end, PRs, merge, poller, scanner and git over a bare
 * remote; GitHub, the chats and the clock are faked (feature-end-world.ts).
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bringBackNotice, FEATURE_END_MESSAGES } from "@featra/work-format";
import { REVERTED_TRAILER } from "../src/feature-landing.ts";
import { backRef } from "../src/feature-reverted.ts";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";
import { ID, PR2, revertedWorld } from "./feature-reverted-world.ts";

const w = featureWorld();
const r = revertedWorld(w);
const m = FEATURE_END_MESSAGES;
const { blocked, prs } = r;
const there = (branch: string) => w.remoteGit("rev-parse", branch);
/** The commits that bring the feature back, on its branch here. */
const rejoins = () => r.git("rev-list", `--grep=^${REVERTED_TRAILER}`, FEATURE_BRANCH).split("\n").filter(Boolean);

describe("Create PR for a feature main reverted, with something in the way", () => {
  it("adds no second commit on a second click after the PR couldn't open, and opens none by itself", async () => {
    await r.begin({ yaml: "openFeaturePrs: true\n" });
    await r.reverted();
    await w.gh.change((s) => void (s.createFails = "HTTP 500"));
    await expect(r.createPr()).rejects.toThrow(/Couldn't open/);
    const made = rejoins();
    expect(made).toHaveLength(1);
    await w.gh.change((s) => void delete s.createFails);
    await w.restart();
    await w.poll();
    expect(blocked()).toBe(m.reverted("main", false, true));
    expect(await prs()).toHaveLength(1);
    await r.createPr();
    expect(rejoins()).toEqual(made);
    expect(w.onFeature().pr).toBe(PR2);
  });

  it.each(["main", FEATURE_BRANCH])("changes and pushes nothing when %s moves on GitHub meanwhile", async (moves) => {
    await r.begin();
    await r.reverted();
    const [here, onGithub] = [w.tip(FEATURE_BRANCH), there(FEATURE_BRANCH)];
    let moved = "";
    w.onGit = async (args) => {
      // Once the commit is made, before anything moves.
      if (moved || args[0] !== "commit-tree" || !args.some((a) => a.includes(REVERTED_TRAILER))) return;
      const at = there(moves);
      moved = w.remoteGit("commit-tree", `${at}^{tree}`, "-p", at, "-m", "Meanwhile");
      w.remoteGit("update-ref", `refs/heads/${moves}`, moved, at);
    };
    await expect(r.createPr()).rejects.toThrow(m.bringBackMoved(moves));
    expect(moved).not.toBe("");
    expect(w.tip(FEATURE_BRANCH)).toBe(here);
    expect(there(FEATURE_BRANCH)).toBe(moves === "main" ? onGithub : moved);
    expect(await prs()).toHaveLength(1);
  });

  it("leaves uncommitted changes alone where the branch is open, and works once they are committed", async () => {
    await r.begin();
    await r.reverted();
    const tree = join(w.repo.root, "feature-tree");
    r.git("worktree", "add", "-q", tree, FEATURE_BRANCH);
    const tip = w.tip(FEATURE_BRANCH);
    await writeFile(join(tree, "more.txt"), "unsaved\n");
    await expect(r.createPr()).rejects.toThrow(m.bringBackBusy(FEATURE_BRANCH));
    expect(await readFile(join(tree, "more.txt"), "utf8")).toBe("unsaved\n");
    expect(w.tip(FEATURE_BRANCH)).toBe(tip);
    w.repo.commit(tree, "saved");
    await r.createPr();
    expect(r.git("show", `${FEATURE_BRANCH}:more.txt`)).toBe("unsaved");
    expect(w.repo.git(tree, "status", "--porcelain", "--", "more.txt", "feature.txt")).toBe("");
  });

  it("names the files that conflict, keeps the branch, and goes on once the Dev Lead did as told", async () => {
    await r.begin();
    await r.reverted();
    r.commitOnGithub("feature.txt", "something else\n");
    await w.poll();
    const tip = w.tip(FEATURE_BRANCH);
    await expect(r.createPr()).rejects.toThrow(m.bringBackConflicts("main", "feature.txt"));
    await expect(r.createPr()).rejects.toThrow(m.bringBackConflicts("main", "feature.txt"));
    expect(w.tip(FEATURE_BRANCH)).toBe(tip);
    expect(there(FEATURE_BRANCH)).toBe(tip);
    expect(await prs()).toHaveLength(1);
    const told = w.notices.filter((n) => n.notice.outcome === "behind main").map((n) => n.notice.summary);
    expect(told).toEqual([bringBackNotice("feature.txt", backRef(ID))]);

    // What the notice says, step by step: never does the branch have less than the whole feature.
    await r.inBranch((run) => void run(...told[0]!.match(/run git (merge [^ ,]+)/)![1]!.split(" ")));
    await w.settle();
    expect(r.files(r.dir(), FEATURE_BRANCH)).toEqual(["feature.txt", "more.txt"]);
    await expect(r.createPr()).rejects.toThrow(m.bringBackConflicts("main", "feature.txt"));
    expect(r.git("show", `${FEATURE_BRANCH}:feature.txt`)).toMatch(/^<<<<<<< /);
    await w.commitOn(FEATURE_BRANCH, "feature.txt", "both\n");
    await w.settle();
    await w.poll();
    expect(await prs()).toHaveLength(1);
    await r.createPr();
    expect(w.onFeature().pr).toBe(PR2);
    expect(r.git("for-each-ref", "refs/featra")).toBe("");
    await r.pass();
    await w.poll();
    r.stillOpen();
    await r.merge();
    expect(w.onMain().status).toBe("done");
    expect(r.files(r.dir(), "main")).toEqual(["feature.txt", "more.txt"]);
    expect(r.git("show", "main:feature.txt")).toBe("both");
  });

  it("isn't needed while main on GitHub has the work, and says so", async () => {
    await r.begin();
    const merge = await w.mergedOnGithub();
    r.git("pull", "-q", "--ff-only", "origin", "main");
    r.git("revert", "--no-edit", "-m", "1", merge);
    await w.poll();
    expect(blocked()).toBe(m.reverted("main", false, true));
    const tip = w.tip(FEATURE_BRANCH);
    await expect(r.createPr()).rejects.toThrow(m.revertedHere("main"));
    expect(w.tip(FEATURE_BRANCH)).toBe(tip);
  });
});
