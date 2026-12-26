/**
 * A story whose folder has something git hasn't finished (BUG-98): Merge is refused and says so, by hand, by the Dev
 * Lead's tool and on its own, locally and through GitHub, and nothing is merged, pushed or removed. Once it is finished
 * or cancelled the story merges on its own. Abandoning one in the middle of a rebase shows what its folder has. The
 * real merge, request, auto-merge, abandon, start, scanner and watches, and real git; GitHub is the fake `gh` over a
 * bare remote, and the chat manager and the clock are faked.
 */
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ABANDON_MESSAGES, isMerged, notMergedOf, parseCard, warningLines } from "@featra/work-format";
import { runGit } from "../src/git-run.ts";
import { REMOVE_NOTES } from "../src/merge-git.ts";
import { unfinishedIn } from "../src/unfinished.ts";
import { autoMergeWorld } from "./auto-merge-world.ts";
import { card } from "./card-repo.ts";
import { mergePuttingAside } from "./nested-site.ts";
import { goWrong, type Trouble } from "./sign-in-trouble.ts";
import { abandonWorld, FEATURE_BRANCH, STORY_BRANCH } from "./story-abandon-world.ts";
import { LEAD } from "./story-merge-world.ts";
import { storyCard } from "./story-prs-world.ts";
import { startStory2 } from "./story-start.ts";

const UNFINISHED = "STORY-1 has an unfinished merge or update. Finish it first.";
const SEARCHING = "STORY-1 has an unfinished search through its commits. Finish it first.";
const UNREAD = "Couldn't check STORY-1's folder. Try again.";
const OWN = "the story itself (unfinished merge or update)";

type World = ReturnType<typeof abandonWorld>["m"];

/** Git in the story's folder, stopped by `args`: it must not end well. */
const stops = ({ w }: World, ...args: string[]) => expect(() => w.repo.git(w.tree, ...args)).toThrow("Command failed");

/** A commit of `work.txt` on another branch that clashes with the story's. */
async function clash({ w }: World) {
  w.repo.git(w.repo.main, "branch", "clash", `${STORY_BRANCH}~2`);
  await w.repo.commitOn("clash", (tree) => writeFile(join(tree, "work.txt"), "clash\n"), "clash");
}
const rebase = (m: World) => stops(m, "rebase", "-q", "--force-rebase", "-x", "false", "HEAD~1");

/** How each is left unfinished in the story's folder, and what Merge says. */
const STATES: [string, (m: World) => unknown, string][] = [
  ["a rebase", rebase, UNFINISHED],
  [
    "a rebase that put a changed file aside",
    async (m) => {
      await writeFile(join(m.w.tree, "work.txt"), "changed\n");
      stops(m, "rebase", "-q", "--autostash", "--force-rebase", "-x", "false", "HEAD~1");
    },
    UNFINISHED,
  ],
  ["a rebase by patches", async (m) => (await clash(m), stops(m, "rebase", "-q", "--apply", "clash")), UNFINISHED],
  [
    "a rebase whose folder is back on its branch",
    (m) => (rebase(m), m.w.repo.git(m.w.tree, "checkout", "-q", STORY_BRANCH)),
    UNFINISHED,
  ],
  ["a merge that stopped", async (m) => (await clash(m), stops(m, "merge", "-q", "clash")), UNFINISHED],
  [
    "a merge that put a changed file aside",
    async (m) => {
      await writeFile(join(m.w.tree, "work.txt"), "changed\n");
      mergePuttingAside(m.w.repo, m.w.tree);
    },
    UNFINISHED,
  ],
  ["a merge that changes nothing", (m) => mergePuttingAside(m.w.repo, m.w.tree), UNFINISHED],
  ["a commit being copied", async (m) => (await clash(m), stops(m, "cherry-pick", "clash")), UNFINISHED],
  [
    "two commits being copied, between them",
    async (m) => {
      await clash(m);
      stops(m, "cherry-pick", "clash", `${STORY_BRANCH}~1`);
      m.w.repo.git(m.w.tree, "commit", "-q", "-a", "--allow-empty", "-m", "copied");
    },
    UNFINISHED,
  ],
  ["a commit being undone", async (m) => (await clash(m), stops(m, "revert", "--no-edit", "clash")), UNFINISHED],
  [
    "a patch that doesn't apply",
    async (m) => {
      const patch = join(m.w.repo.root, "a.patch");
      const diff = "diff --git a/none.txt b/none.txt\n--- a/none.txt\n+++ b/none.txt\n@@ -1 +1 @@\n-one\n+two\n";
      await writeFile(patch, `From: A <a@example.invalid>\nSubject: [PATCH] a\n\n---\n${diff}`);
      stops(m, "am", "-q", patch);
    },
    UNFINISHED,
  ],
  ["a search through its commits", (m) => m.w.repo.git(m.w.tree, "bisect", "start", "HEAD", "HEAD~3"), SEARCHING],
  [
    "a folder that can't be read",
    // Git hides the file, and Windows doesn't open a hidden one to write it anew.
    async (m) => {
      await rm(join(m.w.tree, ".git"));
      await writeFile(join(m.w.tree, ".git"), "gitdir: nowhere\n");
    },
    UNREAD,
  ],
];

describe("merging a story whose folder isn't finished", () => {
  const a = abandonWorld();
  const { m } = a;
  const { w } = m;

  /** STORY-1 Verified, with three commits and its card committed, so its folder has no change. */
  async function ready(options: Parameters<typeof a.start>[0]) {
    await a.start(options);
    await a.commitInTree("one.txt", "one");
    await m.verified();
    w.repo.commit(w.tree, "its card");
    m.checked = m.tip(STORY_BRANCH);
    if (options?.remote !== false) w.repo.git(w.tree, "push", "-q", "--force", "origin", STORY_BRANCH);
  }

  it.each(STATES)("is refused, by hand and by the Dev Lead's tool, and changes nothing: %s", async (_, leave, why) => {
    await ready({ remote: true, noGh: true });
    await leave(m);
    await w.settle();
    const before = { feature: m.tip(FEATURE_BRANCH), story: m.tip(STORY_BRANCH), remote: w.remoteBranches() };
    await expect(m.merges.merge(w.repo.main, "STORY-1")).rejects.toThrow(why);
    await expect(m.requests.request(w.repo.main, { story: "STORY-1" }, LEAD)).rejects.toThrow(why);
    expect({ asked: m.asked, retired: m.retired, sent: m.sent }).toEqual({ asked: [], retired: [], sent: [] });
    expect({ feature: m.tip(FEATURE_BRANCH), story: m.tip(STORY_BRANCH), remote: w.remoteBranches() }).toEqual(before);
    expect(m.treeExists()).toBe(true);
  });

  it.each([
    ["on its branch", (world: World) => mergePuttingAside(world.w.repo, world.w.tree)],
    ["off its branch", rebase],
  ])("is refused through GitHub too, with its folder %s", async (_, leave) => {
    await ready({});
    leave(m);
    await w.settle();
    await expect(m.merges.merge(w.repo.main, "STORY-1")).rejects.toThrow(UNFINISHED);
    expect(await w.callsOf("pr merge")).toEqual([]);
    expect(w.remoteBranches()).toContain(STORY_BRANCH);
    expect(m.treeExists()).toBe(true);
  });

  it.each<[Trouble, string]>([
    ["erroring", "can't confirm the sign-in"],
    ["signed out", "says it is signed out"],
  ])("says what to finish before anything GitHub needs: %s, where it %s", async (trouble) => {
    await ready({});
    mergePuttingAside(w.repo, w.tree);
    await goWrong(trouble, w.gh, w.detection);
    await expect(m.merges.merge(w.repo.main, "STORY-1")).rejects.toThrow(UNFINISHED);
    expect(m.treeExists()).toBe(true);
  });
  it("knows the folder off its branch when the feature's card names no branch, as a started story's", async () => {
    await ready({ remote: false });
    const unstarted = storyCard("Ready", { branch: null });
    await w.repo.commitOn(FEATURE_BRANCH, (tree) => w.repo.write(tree, unstarted), "unstarted");
    rebase(m);
    await w.settle();
    await expect(m.merges.merge(w.repo.main, "STORY-1")).rejects.toThrow(UNFINISHED);
    w.repo.git(w.tree, "rebase", "--abort");
    await w.settle();
    await expect(m.merges.merge(w.repo.main, "STORY-1")).resolves.toEqual({ remains: [] });
  });

  it("still has no folder of its own when a rebase is another's", async () => {
    await ready({ remote: false });
    rebase(m);
    w.repo.git(w.tree, "rebase", "--abort");
    w.repo.git(w.tree, "checkout", "-q", "-b", "featra/story-9-other");
    rebase(m);
    await w.settle();
    await expect(m.merges.merge(w.repo.main, "STORY-1")).rejects.toThrow("STORY-1 has no folder of its own to merge.");
  });

  it("doesn't take what it can't read for finished", async () => {
    await a.start({ remote: false });
    await expect(unfinishedIn(join(w.repo.root, "nowhere"))).rejects.toThrow("ENOENT");
  });
});

describe("a story that merges on its own while its folder isn't finished", () => {
  const { m, w, autoMerge, provenAt, proven, onFeature, settled, stopAll } = autoMergeWorld();
  const reasons = () => m.notices.map((n) => n.notice.outcome);

  /** A merge begun in the story's folder that changes no file; its card's changes stay in the folder. */
  function beginMerge() {
    const side = w.repo.git(w.tree, "commit-tree", "-p", "HEAD~1", "-m", "side", "HEAD^{tree}").trim();
    w.repo.git(w.tree, "merge", "-q", "--no-commit", "-s", "ours", side);
  }
  async function stopped() {
    await m.start({ remote: false });
    await proven();
    beginMerge();
    const auto = autoMerge();
    await settled(auto);
    await settled(auto);
    expect(isMerged(onFeature())).toBe(false);
    expect(m.logs).toEqual([`STORY-1 didn't merge on its own: ${UNFINISHED}`]);
    return auto;
  }

  it("waits, logs why once, and merges without a click after the merge is cancelled", async () => {
    const auto = await stopped();
    for (let i = 0; i < 3; i++) {
      w.clock.advance(120_000);
      await settled(auto);
    }
    // A wait, not the story's own refusal, which would stand until another commit.
    expect(reasons()).toEqual([]);
    expect(notMergedOf(await w.read())).toBeNull();
    expect(m.logs).toEqual([`STORY-1 didn't merge on its own: ${UNFINISHED}`]);
    w.repo.git(w.tree, "merge", "--abort");
    w.clock.advance(120_000);
    await settled(auto);
    expect(isMerged(onFeature())).toBe(true);
    expect(reasons()).toEqual(["merged"]);
    stopAll();
  });

  it("merges as soon as a session that cancelled it is idle", async () => {
    const auto = await stopped();
    w.repo.git(w.tree, "merge", "--abort");
    m.chatsChanged();
    await settled(auto);
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
  });

  it("merges after the merge is finished with a commit and checked", async () => {
    const auto = await stopped();
    w.repo.git(w.tree, "commit", "-q", "-m", "merged side");
    await provenAt(w.tree, "STORY-1", m.tip(STORY_BRANCH));
    await settled(auto);
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
  });

  it("merges after a restart when it was cancelled meanwhile", async () => {
    await stopped();
    stopAll();
    w.repo.git(w.tree, "merge", "--abort");
    const auto = autoMerge();
    await settled(auto);
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
  });

  it("merges after a rebase that took its folder off the branch is cancelled", async () => {
    await m.start({ remote: false });
    await proven();
    stops(m, "rebase", "-q", "--autostash", "--force-rebase", "-x", "false", "HEAD~1");
    const auto = autoMerge();
    await settled(auto);
    expect(isMerged(onFeature())).toBe(false);
    w.repo.git(w.tree, "rebase", "--abort");
    await settled(auto);
    expect(isMerged(onFeature())).toBe(true);
    stopAll();
  });
});

describe("abandoning a story in the middle of a rebase", () => {
  const a = abandonWorld();
  const { m } = a;
  const { w } = m;

  async function rebasing() {
    await a.start({ remote: false });
    await m.verified();
    w.repo.commit(w.tree, "its card");
    await writeFile(join(w.tree, "work.txt"), "changed\n");
    stops(m, "rebase", "-q", "--autostash", "--force-rebase", "-x", "false", "HEAD~1");
    await writeFile(join(w.tree, "new.txt"), "mine\n");
  }

  it("says what its folder has, asks again when that changed, and removes it once confirmed", async () => {
    await rebasing();
    const first = await a.check();
    expect(first).toMatchObject({ files: ["new.txt"], nested: [OWN], branch: STORY_BRANCH });
    await a.commitInTree("new.txt", "made while rebasing");
    await expect(a.abandon(true, first.token)).rejects.toThrow(ABANDON_MESSAGES.changed("STORY-1"));
    expect(a.treeExists()).toBe(true);
    const warning = await a.check();
    expect(warning.unpushed.join("\n")).toMatch(/made while rebasing/);
    expect(warningLines(warning).risks).toContain(`Work in its folder that may not be saved anywhere else: ${OWN}`);
    await expect(a.abandon(true, warning.token)).resolves.toMatchObject({ remains: [] });
    expect({ folder: a.treeExists(), branch: m.hasBranch(STORY_BRANCH) }).toEqual({ folder: false, branch: false });
    expect(a.cardOn(FEATURE_BRANCH)?.status).toBe("Cancelled");
  });

  it("keeps the folder and the branch, and says so, when git can't remove it", async () => {
    await rebasing();
    const { token } = await a.check();
    m.gitRun = async (...args) => {
      if (args[2].includes("remove")) return { code: 128, stdout: "", stderr: "fatal: no" };
      return runGit(...args);
    };
    await expect(a.abandon(true, token)).resolves.toMatchObject({
      remains: [REMOVE_NOTES.folder(w.tree), REMOVE_NOTES.branch(STORY_BRANCH)],
    });
    expect({ folder: a.treeExists(), branch: m.hasBranch(STORY_BRANCH) }).toEqual({ folder: true, branch: true });
  });

  it("takes a folder in the middle of a search with it too", async () => {
    await a.start({ remote: false });
    await a.commitInTree("one.txt", "one");
    await a.commitInTree("two.txt", "two");
    w.repo.git(w.tree, "bisect", "start", "HEAD", "HEAD~2");
    await expect(a.abandon(true, (await a.check()).token)).resolves.toMatchObject({ remains: [] });
    expect({ folder: a.treeExists(), branch: m.hasBranch(STORY_BRANCH) }).toEqual({ folder: false, branch: false });
  });

  it("keeps the folder of a start that is taken back in the middle of a merge", async () => {
    await a.start({ remote: false });
    await w.repo.write(w.repo.main, card("STORY-2", "story", "FEAT-1", "Ready"));
    await w.settle();
    const made = await startStory2(w);
    w.repo.commit(made.cwd, "begun");
    await writeFile(join(made.cwd, "feature.txt"), "changed\n");
    mergePuttingAside(w.repo, made.cwd);
    const notes = await made.undo();
    expect(notes[0]).toBe(
      `The story's folder ${made.cwd} is still there. It has work that may not be saved anywhere else: ${OWN}.`,
    );
    expect(notes[1]).toMatch(/featra\/story-2/);
    expect(w.repo.git(made.cwd, "show", "MERGE_AUTOSTASH:feature.txt")).toBe("changed");
    expect(parseCard(await w.repo.read(made.cwd, "STORY-2")).id).toBe("STORY-2");
  });
});
