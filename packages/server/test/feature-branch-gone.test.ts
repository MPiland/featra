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

const setting = (key: string) => `branch.${FEATURE_BRANCH}.${key}`;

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
  const follow = (remote: string, merge: string) => {
    w.repo.git(w.repo.main, "config", setting("remote"), remote);
    w.repo.git(w.repo.main, "config", setting("merge"), merge);
  };
  const upstream = () =>
    ["remote", "merge"].map((key) => w.repo.git(w.repo.main, "config", "--default", "", "--get", setting(key)).trim());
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

  it("is known by git's tracking ref alone, as when the user sent the branch", async () => {
    await w.start();
    w.repo.git(w.repo.main, "push", "-q", "origin", FEATURE_BRANCH);
    w.repo.git(w.remote, "update-ref", "-d", `refs/heads/${FEATURE_BRANCH}`);
    await w.move("In Review");
    expect(prOf("STORY-1")?.note).toBe(NOTE);
    expect(w.remoteBranches()).toEqual([]);
  });

  it.each([
    ["origin", "refs/heads/main"],
    ["fork", `refs/heads/${FEATURE_BRANCH}`],
  ])("is sent when it never was there, though it follows %s's %s, which stays its upstream", async (remote, merge) => {
    await w.start();
    follow(remote, merge);
    await w.move("In Review");
    expect(w.remoteBranches()).toContain(FEATURE_BRANCH);
    expect(await heads()).toEqual([STORY_BRANCH]);
    expect(upstream()).toEqual([remote, merge]);
  });

  it("has no upstream after Featra sent it, when it had none", async () => {
    await w.start();
    await w.move("In Review");
    expect(w.remoteBranches()).toContain(FEATURE_BRANCH);
    expect(upstream()).toEqual(["", ""]);
  });

  it("is known by the upstream the user gave it, once git here has forgotten it", async () => {
    await w.start();
    follow("origin", `refs/heads/${FEATURE_BRANCH}`);
    await w.move("In Review");
    expect(prOf("STORY-1")?.note).toBe(NOTE);
  });

  it("is still known once the remote has another name", async () => {
    await deleted();
    w.repo.git(w.repo.main, "fetch", "-q", "--prune", "origin");
    w.repo.git(w.repo.main, "remote", "rename", "origin", "github");
    await moreStories(w);
    await nextPoll();
    expect(prOf("STORY-2")?.note).toBe(NOTE);
    expect(w.remoteBranches()).toEqual([STORY_BRANCH]);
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

  const finish = async () => {
    await w.repo.commitOn(
      FEATURE_1,
      (tree) => w.repo.write(tree, card("STORY-2", "story", "FEAT-1", "Done")),
      "STORY-2 finished",
    );
    await w.poll();
  };
  /** The feature finished once its branch, sent for a story's PR, was deleted on GitHub. */
  const goneThenFinished = async () => {
    await w.start({ gh: { prs: [], next: 1 }, checks: "ci", story2: "In Progress" });
    w.repo.git(w.repo.main, "push", "-q", "-u", "origin", FEATURE_1);
    w.remoteGit("update-ref", "-d", `refs/heads/${FEATURE_1}`);
    await finish();
  };

  it("opens by itself, and its note goes, once someone restored the branch on GitHub", async () => {
    await goneThenFinished();
    expect(state()?.note).toBe(noteOf(FEATURE_1));
    await w.poll();
    expect(state()?.note).toBe(noteOf(FEATURE_1));
    w.repo.git(w.repo.main, "push", "-q", "origin", FEATURE_1);
    await w.poll();
    expect(state()?.note ?? null).toBeNull();
    expect(w.onFeature().pr).toBe(FEATURE_PR);
  });

  it("leaves the upstream the user gave its branch", async () => {
    await w.start({ gh: { prs: [], next: 1 }, checks: "ci", story2: "In Progress" });
    w.repo.git(w.repo.main, "config", `branch.${FEATURE_1}.remote`, "fork");
    w.repo.git(w.repo.main, "config", `branch.${FEATURE_1}.merge`, "refs/heads/mine");
    await finish();
    expect(branches()).toContain(FEATURE_1);
    expect(w.repo.git(w.repo.main, "config", `branch.${FEATURE_1}.remote`).trim()).toBe("fork");
    expect(w.repo.git(w.repo.main, "config", `branch.${FEATURE_1}.merge`).trim()).toBe("refs/heads/mine");
  });

  it("gives its branch no upstream, when it had none", async () => {
    await w.start({ gh: { prs: [], next: 1 }, checks: "ci", story2: "In Progress" });
    await finish();
    expect(branches()).toContain(FEATURE_1);
    const upstream = (key: string) =>
      w.repo.git(w.repo.main, "config", "--default", "", "--get", `branch.${FEATURE_1}.${key}`).trim();
    expect([upstream("remote"), upstream("merge")]).toEqual(["", ""]);
  });

  it("doesn't send the base again either", async () => {
    await w.start({ gh: { prs: [], next: 1 }, checks: "ci", story2: "In Progress" });
    w.remoteGit("update-ref", "-d", "refs/heads/main");
    await finish();
    expect(state()?.note).toBe(noteOf("main"));
    expect(branches()).not.toContain("main");
    expect((await w.gh.load()).prs).toEqual([]);
  });

  it("isn't opened by itself, says so, and Create PR sends the branch and opens it", async () => {
    await goneThenFinished();
    expect(branches()).toEqual(["main"]);
    expect(state()).toEqual({ status: null, create: true, opening: false, note: noteOf(FEATURE_1) });
    expect((await w.gh.load()).prs).toEqual([]);

    await w.features.createPr(w.repo.main, "FEAT-1");
    expect(branches()).toContain(FEATURE_1);
    expect(w.onFeature().pr).toBe(FEATURE_PR);
  });
});
