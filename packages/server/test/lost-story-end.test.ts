/**
 * A feature isn't finished while a story under it is, whose folder or files are missing (BUG-157): Approve and the
 * settling of a PR merged on GitHub wait for it, and say which folder. Real feature end, merge, PRs, scanner and git;
 * GitHub, the chats and the clock are faked (feature-end-world.ts).
 */
import { describe, expect, it } from "vitest";
import { mergedStory, serializeCard, toIso } from "@featra/work-format";
import { card, cardPath } from "./card-repo.ts";
import { FEATURE_BRANCH, featureWorld } from "./feature-end-world.ts";
import { ID, LOST, ownTree } from "./lost-story.ts";
import { errorOf } from "./story-stop-world.ts";

const w = featureWorld();
const dir = () => w.repo.main;
const approve = () => errorOf(w.features.approve(dir(), "FEAT-1"));
/** STORY-2 in its own worktree, in a project that merges on this computer. */
const begin = async (branch: string, status = "In Progress") => {
  await w.start({ remote: false });
  return ownTree(w.repo, FEATURE_BRANCH, branch, status);
};
/** STORY-2 on the feature's branch as its merge leaves it. */
const mergedThere = (branch: string) =>
  w.commitOn(
    FEATURE_BRANCH,
    cardPath(ID),
    serializeCard(
      mergedStory(card(ID, "story", "FEAT-1", "Done", { branch }), FEATURE_BRANCH, "system", toIso(w.clock.now())),
    ),
  );

describe("Approve of a feature with an unfinished story", () => {
  it.each(LOST)("is refused while its %s is missing, on %s, and says so", async (way, branch) => {
    const story = await begin(branch);
    await story.lose(way);
    await w.settle();
    expect(await approve()).toBe(story.why(way));
    expect(w.onFeature().status).toBe("active");
    expect(w.onFeature().history).toEqual(w.onMain().history);
    expect(w.onMain().status).toBe("active");
  });

  it("is refused too when its last commit says Done but the feature doesn't have it", async () => {
    const story = await begin("story/2-more", "Done");
    await story.lose("folder");
    await w.settle();
    expect(await approve()).toBe(story.why("folder"));
    expect(w.onMain().status).toBe("active");
  });
});

describe("Approve of a feature whose stories are all finished", () => {
  it.each(LOST)("goes on when a merged story's %s is missing, on %s", async (way, branch) => {
    const story = await begin(branch, "Done");
    await mergedThere(branch);
    await story.lose(way);
    await w.settle();
    expect(await approve()).toBeNull();
    expect(w.onMain().status).toBe("done");
  });

  it.each([
    ["in place", false],
    ["removed by Featra", true],
  ])("goes on with a finished story's folder %s", async (_what, removed) => {
    const story = await begin("story/2-more", "Done");
    await mergedThere("story/2-more");
    if (removed) w.repo.git(dir(), "worktree", "remove", "--force", story.tree);
    await w.settle();
    expect(await approve()).toBeNull();
    expect(w.onMain().status).toBe("done");
  });

  it("is refused when the lost story's last commit has work that came after it was merged", async () => {
    await w.start({ remote: false });
    await mergedThere("work/x");
    const merged = mergedStory(card(ID, "story", "FEAT-1", "Done"), FEATURE_BRANCH, "system", toIso(w.clock.now()));
    const again = { at: toIso(w.clock.now()), field: "reopened" as const, from: "Done", to: "In Progress", by: "user" };
    const story = await ownTree(w.repo, FEATURE_BRANCH, "work/x", "In Progress", {
      history: [...merged.history, again],
    });
    await story.lose("files");
    await w.settle();
    expect(await approve()).toBe(story.why("files"));
  });

  it("waits no longer once the lost story's folder is forgotten and the feature has it finished", async () => {
    const story = await begin("work/x");
    await story.lose("folder");
    await w.settle();
    expect(await approve()).toBe(story.why("folder"));
    await mergedThere("work/x");
    w.repo.git(dir(), "worktree", "prune");
    await w.settle();
    expect(await approve()).toBeNull();
  });
});

const merged = async (branch: string, status: string, before: () => Promise<void> = async () => {}) => {
  await w.start({ gh: { prs: [], next: 1 }, yaml: "openFeaturePrs: false\n" });
  const story = await ownTree(w.repo, FEATURE_BRANCH, branch, status);
  await before();
  await w.acceptOnBranch();
  await w.settle();
  await w.features.createPr(dir(), "FEAT-1");
  return story;
};

describe("an accepted feature whose PR was merged on GitHub", () => {
  it.each(LOST)("isn't Done while an unfinished story's %s is missing, on %s", async (way, branch) => {
    const story = await merged(branch, "In Progress");
    await story.lose(way);
    await w.mergedOnGithub();
    await w.poll();
    await w.poll();
    expect(w.onMain().status).toBe("active");
    expect(await errorOf(w.features.merge(dir(), "FEAT-1"))).toBe(story.why(way));
  });

  it.each(LOST)("is settled when a merged story's %s is missing, on %s", async (way, branch) => {
    const story = await merged(branch, "Done", () => mergedThere(branch));
    await story.lose(way);
    await w.mergedOnGithub();
    await w.poll();
    await w.poll();
    expect(w.onMain().status).toBe("done");
  });
});
