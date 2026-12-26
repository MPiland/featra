/**
 * A story whose folder has something git hasn't finished (BUG-98): Merge is refused and says so, by hand and by the Dev
 * Lead's tool, locally and through GitHub, and nothing is merged, pushed or removed. The real merge, request, scanner
 * and watches, and real git; GitHub is the fake `gh` over a bare remote, and the chat manager and the clock are faked.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { unfinishedIn } from "../src/unfinished.ts";
import { mergePuttingAside } from "./nested-site.ts";
import { goWrong, type Trouble } from "./sign-in-trouble.ts";
import { abandonWorld, FEATURE_BRANCH, STORY_BRANCH } from "./story-abandon-world.ts";
import { LEAD } from "./story-merge-world.ts";
import { storyCard } from "./story-prs-world.ts";
import { rebase, STATES, UNFINISHED } from "./unfinished-states.ts";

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
    ["on its branch", (world: typeof m) => mergePuttingAside(world.w.repo, world.w.tree)],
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

  it("knows the folder off its branch by the branch its card names, when that doesn't name the story", async () => {
    await ready({ remote: false });
    w.repo.git(w.tree, "branch", "-m", "topic");
    const named = storyCard("In Review", { branch: "topic" });
    await w.repo.commitOn(FEATURE_BRANCH, (tree) => w.repo.write(tree, named), "named");
    rebase(m);
    await w.settle();
    await expect(m.merges.merge(w.repo.main, "STORY-1")).rejects.toThrow(UNFINISHED);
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
