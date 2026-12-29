/**
 * BUG-124: Create PR for a feature that main reverted after its merge. One commit on the branch brings the whole
 * feature back beside what main got since, and a new PR opens; only on the user's click, and nothing merges by itself
 * after it. Whatever is in the way leaves every branch as it was, and is said. Real feature end, PRs, merge, poller,
 * scanner and git over a bare remote; GitHub, the chats and the clock are faked (feature-end-world.ts).
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { bringBackNotice, evidenceState, FEATURE_END_MESSAGES, parseCard, serializeCard } from "@featra/work-format";
import { REVERTED_TRAILER } from "../src/feature-landing.ts";
import { backRef } from "../src/feature-rejoin.ts";
import { card, cardPath } from "./card-repo.ts";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";
import { ID, PR2, revertedWorld } from "./feature-reverted-world.ts";
import { passUat } from "./feature-uat-passed.ts";

const w = featureWorld();
const r = revertedWorld(w);
const m = FEATURE_END_MESSAGES;
const there = (branch: string) => w.remoteGit("rev-parse", branch);
/** The commits that bring the feature back, on its branch here. */
const rejoins = () => r.git("rev-list", `--grep=^${REVERTED_TRAILER}`, FEATURE_BRANCH).split("\n").filter(Boolean);
const prs = async () => (await w.gh.load()).prs;
const blocked = () => w.features.mergeState(r.dir(), ID)?.blocked;

/** Main reverted FEAT-1's merge on GitHub; the merge. */
async function reverted() {
  const merge = await w.mergedOnGithub();
  r.revertOnGithub(merge);
  await w.poll();
  expect(blocked()).toBe(m.reverted("main", false, true));
  return merge;
}

describe("Create PR for a feature main reverted", () => {
  it.each(["merged", "squash-merged"])("brings the whole feature back beside main's own work: %s", async (how) => {
    await r.begin();
    const old = w.tip(FEATURE_BRANCH);
    const merge = how === "merged" ? await w.mergedOnGithub() : await r.squashedOnGithub();
    await r.commitOnGithub("main.txt", "main's own\n");
    r.revertOnGithub(merge);
    await w.poll();
    await r.createPr();
    expect(w.onFeature().pr).toBe(PR2);
    expect(evidenceState(w.onFeature()).accepted).toBe(true);
    expect(r.git("merge-base", old, FEATURE_BRANCH)).toBe(old);
    expect(r.git("merge-base", there("main"), FEATURE_BRANCH)).toBe(there("main"));
    expect(r.files(w.remote, FEATURE_BRANCH)).toEqual(["feature.txt", "main.txt", "more.txt"]);

    // Accepted and all checks passed, and still only the user's click merges it.
    await r.pass();
    await w.poll();
    await w.restart();
    await w.poll();
    r.stillOpen();
    expect(await w.callsOf("pr merge")).toEqual([]);
    expect(w.features.mergeState(r.dir(), ID)).toMatchObject({ mergeable: true, blocked: null });
    await r.merge();
    expect(w.onMain().status).toBe("done");
    expect(r.files(r.dir(), "main")).toEqual(["feature.txt", "main.txt", "more.txt"]);
    expect(r.told()).toHaveLength(1);
  });

  it("doesn't merge a feature accepted at UAT by itself either", async () => {
    await w.start({ gh: { prs: [], next: 1 }, checks: "ci", yaml: "uat: true\n" });
    await passUat(w);
    await w.settle();
    await reverted();
    await r.createPr();
    await r.pass();
    await w.poll();
    await w.poll();
    r.stillOpen();
    expect(await w.callsOf("pr merge")).toEqual([]);
    await r.merge();
    expect(w.onMain().status).toBe("done");
  });

  it("takes no other card back that main changed since, and keeps the feature's own", async () => {
    await r.begin();
    // The branch has old copies of both: another feature's card, and its own story's as it finished it.
    const story = card("STORY-1", "story", "FEAT-1", "Done", { title: "As the branch has it" });
    await w.commitOn(FEATURE_BRANCH, cardPath("STORY-1"), serializeCard(story));
    await w.commitOn(FEATURE_BRANCH, cardPath("FEAT-9"), serializeCard(card("FEAT-9", "feature", null, "draft")));
    await w.poll();
    const merge = await w.mergedOnGithub();
    const other = serializeCard(card("FEAT-9", "feature", null, "approved", { title: "Changed on main" }));
    await r.commitOnGithub(cardPath("FEAT-9"), other);
    // Main has the story's card by another file name as well: the branch keeps one card of it.
    const renamed = cardPath("STORY-1").replace(/\.md$/, "-renamed.md");
    await r.commitOnGithub(renamed, serializeCard({ ...story, title: "As main has it" }));
    r.onGithubMain(w.remoteGit("merge-tree", "--write-tree", "main", "main").split("\n")[0]!, "Nothing");
    // The revert takes out the work, and main keeps the card it changed.
    w.repo.git(r.dir(), "fetch", "-q", w.remote, "+refs/heads/main:refs/heads/theirs");
    await w.repo.commitOn(
      "theirs",
      (tree) => {
        w.repo.git(tree, "rm", "-q", "feature.txt", "more.txt");
        return Promise.resolve();
      },
      `Revert\n\nThis reverts commit ${merge}.`,
    );
    r.git("push", "-q", w.remote, "theirs:main");
    await w.poll();
    await r.createPr();
    expect(w.repo.show(r.dir(), FEATURE_BRANCH, "FEAT-9")).toBe(other);
    expect(parseCard(w.repo.show(r.dir(), FEATURE_BRANCH, "STORY-1")).title).toBe("As the branch has it");
    const cards = r.git("ls-tree", "-r", "--name-only", FEATURE_BRANCH, "--", ".featra/cards/").split("\n");
    expect(cards.filter((path) => path.includes("STORY-1"))).toEqual([cardPath("STORY-1")]);
    expect(r.files(r.dir(), FEATURE_BRANCH)).toEqual(["feature.txt", "more.txt"]);
  });

  it("adds no second commit on a second click after the PR couldn't open, and opens none by itself", async () => {
    await r.begin({ yaml: "openFeaturePrs: true\n" });
    await reverted();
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
    await reverted();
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
    await reverted();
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
    await reverted();
    await r.commitOnGithub("feature.txt", "something else\n");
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

/** The Dev Lead takes the feature's changes out on its branch. */
const takeOut = () =>
  w.repo.commitOn(
    FEATURE_BRANCH,
    (tree) => {
      w.repo.git(tree, "rm", "-q", "feature.txt", "more.txt");
      return Promise.resolve();
    },
    "Take the changes out",
  );

describe("main is right as it is", () => {
  it("isn't taken as Done by itself when its branch has none of the changes", async () => {
    await r.begin();
    await reverted();
    await takeOut();
    await w.poll();
    r.stillOpen();
    expect(blocked()).toBe(m.reverted("main", false, true));
  });

  it("is Done by the new PR, with main's files as they are, once the user merges it", async () => {
    await r.begin();
    await reverted();
    await r.createPr();
    await takeOut();
    await w.poll();
    await r.pass();
    await w.poll();
    r.stillOpen();
    await r.merge();
    expect(w.onMain().status).toBe("done");
    expect(r.files(r.dir(), "main")).toEqual([]);
  });
});
