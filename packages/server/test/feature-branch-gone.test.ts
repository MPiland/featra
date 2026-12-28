/**
 * BUG-109: a feature's branch that was on GitHub and was deleted there isn't sent again without a click. Real git over
 * a bare remote, the real PRs, scanner and card lane; only `gh` and the clock are stood in for.
 */
import { describe, expect, it } from "vitest";
import { card } from "./card-repo.ts";
import { FEATURE_BRANCH as FEATURE_1, featureWorld, PR as FEATURE_PR } from "./feature-end-world.ts";
import { MORE, moreStories } from "./push-hook.ts";
import { FEATURE_BRANCH, prWorld, STORY_BRANCH } from "./story-prs-world.ts";

const noteOf = (branch: string) =>
  `${branch} isn't on GitHub any more, so Featra didn't send it again. Create PR sends it and opens the PR.`;

describe("a story's PR, whose feature's branch was deleted on GitHub (BUG-109)", () => {
  const w = prWorld();
  const NOTE = noteOf(FEATURE_BRANCH);
  const prOf = (id: string) => w.prs.prState(w.repo.main, id);
  const nextPoll = async () => {
    w.clock.advance(120_000);
    await w.settle();
    await w.settle();
  };
  /** Enough polls for a story whose tries failed: each wait is twice the last (story-pr-tries.ts). */
  const laterPolls = async () => {
    for (let i = 0; i < 4; i++) await nextPoll();
  };
  const heads = async () => (await w.gh.load()).prs.map((pr) => pr.head);
  /** STORY-1's PR opened, the feature's branch sent for it, and that branch then deleted on GitHub. */
  const deleted = async () => {
    await w.start();
    await w.move("In Review");
    expect(w.remoteBranches()).toEqual([STORY_BRANCH, FEATURE_BRANCH].toSorted());
    w.repo.git(w.remote, "update-ref", "-d", `refs/heads/${FEATURE_BRANCH}`);
  };

  it.each([
    ["at once", async () => {}],
    [
      "once git here has forgotten it, and Featra started again",
      async () => {
        w.repo.git(w.repo.main, "fetch", "-q", "--prune", "origin");
        expect(w.repo.git(w.repo.main, "branch", "-r")).not.toContain(FEATURE_BRANCH);
        await w.restart();
      },
    ],
  ])("isn't sent for the next story's PR, whose card says so and whose Create PR sends it: %s", async (_, since) => {
    await deleted();
    await since();
    await moreStories(w);
    await nextPoll();
    expect(w.remoteBranches()).toEqual([STORY_BRANCH]);
    expect(prOf("STORY-2")).toEqual({ status: null, create: true, opening: false, note: NOTE });
    // It stays so at each read.
    await nextPoll();
    expect(w.remoteBranches()).toEqual([STORY_BRANCH]);
    expect(await heads()).toEqual([STORY_BRANCH]);

    await w.prs.createPr(w.repo.main, "STORY-2");
    await w.settle();
    expect(w.remoteBranches()).toContain(FEATURE_BRANCH);
    expect(await heads()).toContain(MORE["STORY-2"]);
    expect(prOf("STORY-2")).toMatchObject({ note: null, status: { state: "open" } });
    // The user sent it: the other story's PR opens by itself again.
    await laterPolls();
    expect(await heads()).toContain(MORE["STORY-3"]);
    expect(prOf("STORY-3")).toMatchObject({ note: null, status: { state: "open" } });
  });

  it("opens the PR by itself once someone restored the branch on GitHub", async () => {
    await deleted();
    await moreStories(w);
    await nextPoll();
    expect(prOf("STORY-2")?.note).toBe(NOTE);
    w.repo.git(w.repo.main, "push", "-q", "origin", FEATURE_BRANCH);
    await laterPolls();
    expect(await heads()).toContain(MORE["STORY-2"]);
  });

  it("isn't sent with a story's new commits either", async () => {
    await deleted();
    await w.moveOn("In Progress");
    w.repo.commit(w.tree, "Fixed");
    await w.moveOn("In Review");
    const tip = w.repo.git(w.tree, "rev-parse", "HEAD").trim();
    expect(w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim()).toBe(tip);
    expect(w.remoteBranches()).toEqual([STORY_BRANCH]);
  });

  it("is still sent for the first story's PR when it never was on GitHub", async () => {
    await w.start();
    expect(w.remoteBranches()).toEqual([]);
    await w.move("In Review");
    expect(w.remoteBranches()).toContain(FEATURE_BRANCH);
    expect(await heads()).toEqual([STORY_BRANCH]);
  });
});

describe("a finished feature's PR, whose branch was deleted on GitHub (BUG-109)", () => {
  const w = featureWorld();
  const state = () => w.features.prState(w.repo.main, "FEAT-1");
  const branches = () => w.remoteGit("branch", "--format=%(refname:short)").split("\n");

  it("isn't opened by itself, says so, and Create PR sends the branch and opens it", async () => {
    await w.start({ gh: { prs: [], next: 1 }, checks: "ci", story2: "In Progress" });
    // Sent for a story's PR, as Featra does, before the feature was finished.
    w.repo.git(w.repo.main, "push", "-q", "-u", "origin", FEATURE_1);
    w.remoteGit("update-ref", "-d", `refs/heads/${FEATURE_1}`);
    await w.repo.commitOn(
      FEATURE_1,
      (tree) => w.repo.write(tree, card("STORY-2", "story", "FEAT-1", "Done")),
      "STORY-2 finished",
    );
    await w.poll();
    expect(branches()).toEqual(["main"]);
    expect(state()).toEqual({ status: null, create: true, opening: false, note: noteOf(FEATURE_1) });
    expect((await w.gh.load()).prs).toEqual([]);

    await w.features.createPr(w.repo.main, "FEAT-1");
    expect(branches()).toContain(FEATURE_1);
    expect(w.onFeature().pr).toBe(FEATURE_PR);
  });
});
