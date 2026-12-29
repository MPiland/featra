/**
 * BUG-117: a story's own branch that was deleted on GitHub isn't sent again without a click. Real git over a bare
 * remote, the real PRs, scanner and card lane; only `gh` and the clock are stood in for.
 */
import { rename } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { withCheckEvidence } from "@featra/work-format";
import { cardViewIn } from "../src/card-actions.ts";
import { PR_NOTES } from "../src/github-prs.ts";
import { PR_REFUSALS } from "../src/story-prs.ts";
import { FEATURE_BRANCH, prWorld, STORY_BRANCH } from "./story-prs-world.ts";

describe("a story's own branch deleted on GitHub (BUG-117)", () => {
  const w = prWorld();
  const state = () => w.prs.prState(w.repo.main, "STORY-1");
  const nextPoll = async () => {
    w.clock.advance(120_000);
    await w.settle();
    await w.settle();
  };
  const forget = () => w.repo.git(w.repo.main, "fetch", "-q", "--prune", "origin");
  const deleteBranch = () => w.repo.git(w.remote, "update-ref", "-d", `refs/heads/${STORY_BRANCH}`);
  /** STORY-1's PR opened, then its branch deleted on GitHub, which closes the PR (or was after it merged). */
  const deleted = async (to: "CLOSED" | "MERGED" = "CLOSED") => {
    await w.start();
    await w.move("In Review");
    expect(w.remoteBranches()).toContain(STORY_BRANCH);
    const headSha = w.repo.git(w.tree, "rev-parse", "HEAD").trim();
    deleteBranch();
    await w.gh.change((s) => void Object.assign(s.prs[0]!, { state: to, headSha }));
  };
  /** The story goes back to work, gets a commit and comes into review again. */
  const newCommits = async () => {
    await w.moveOn("In Progress");
    w.repo.commit(w.tree, "Fixed");
    await w.moveOn("In Review");
  };

  it.each([
    ["at once", async () => {}],
    [
      "once git here has forgotten it, and Featra started again",
      async () => {
        forget();
        for (const key of ["remote", "merge"])
          w.repo.git(w.repo.main, "config", "--unset", `branch.${STORY_BRANCH}.${key}`);
        await w.restart();
      },
    ],
  ])("isn't sent with the story's new commits, and the card says so: %s", async (_, since) => {
    await deleted();
    await since();
    await newCommits();
    expect(w.remoteBranches()).toEqual([FEATURE_BRANCH]);
    expect(state()?.note).toBe(PR_NOTES.goneAndClosed(STORY_BRANCH));
    await nextPoll();
    expect(w.remoteBranches()).toEqual([FEATURE_BRANCH]);
    expect(state()?.note).toBe(PR_NOTES.goneAndClosed(STORY_BRANCH));
  });

  it("isn't sent for the PR Featra owes the story, whose Create PR sends it", async () => {
    await w.start({ gh: { createFails: "HTTP 502" } });
    await w.move("In Review");
    expect(w.remoteBranches()).toContain(STORY_BRANCH);
    deleteBranch();
    forget();
    await w.gh.change((s) => void delete s.createFails);
    await nextPoll();
    expect(w.remoteBranches()).toEqual([FEATURE_BRANCH]);
    expect(state()).toMatchObject({ create: true, note: PR_NOTES.gone(STORY_BRANCH) });
    await w.prs.createPr(w.repo.main, "STORY-1");
    await w.settle();
    expect(w.remoteBranches()).toContain(STORY_BRANCH);
    expect(state()).toMatchObject({ note: null, status: { state: "open" } });
  });

  it("isn't spoken of by the push itself once its PR was merged", async () => {
    await deleted("MERGED");
    w.repo.commit(w.tree, "Late");
    await w.prs.pushAgain(w.repo.main, "STORY-1");
    expect(state()?.note ?? null).toBeNull();
    expect(w.remoteBranches()).toEqual([FEATURE_BRANCH]);
  });

  it("isn't sent or spoken of once its PR was merged", async () => {
    await deleted("MERGED");
    await newCommits();
    expect(w.remoteBranches()).toEqual([FEATURE_BRANCH]);
    expect(state()?.note ?? null).toBeNull();
  });

  it("is still sent with new commits while it is on GitHub", async () => {
    await w.start();
    await w.move("In Review");
    await newCommits();
    const tip = w.repo.git(w.tree, "rev-parse", "HEAD").trim();
    expect(w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim()).toBe(tip);
    expect(state()?.note ?? null).toBeNull();
  });

  const createPr = async () => {
    await w.prs.createPr(w.repo.main, "STORY-1");
    await w.settle();
  };
  const ghPrs = async () => (await w.gh.load()).prs;

  it.each([
    ["at once", async () => {}],
    ["after a restart", () => w.restart()],
  ])("offers Create PR, which sends it and opens a new PR in place of the closed one: %s", async (_, since) => {
    await deleted();
    const old = (await w.read()).pr;
    await nextPoll();
    await since();
    const asked = { create: true, note: PR_NOTES.goneAndClosed(STORY_BRANCH), status: { state: "closed" } };
    expect(state()).toMatchObject(asked);
    expect(w.remoteBranches()).toEqual([FEATURE_BRANCH]);
    await createPr();
    expect(w.remoteBranches()).toContain(STORY_BRANCH);
    expect(await ghPrs()).toHaveLength(2);
    expect((await w.read()).pr).not.toBe(old);
    expect(state()).toMatchObject({ create: false, note: null, status: { state: "open" } });
  });

  it("keeps why Create PR failed on the card, until another try opens the PR", async () => {
    await deleted();
    await nextPoll();
    await w.gh.change((s) => void (s.createFails = "HTTP 502"));
    await expect(w.prs.createPr(w.repo.main, "STORY-1")).rejects.toThrow(PR_NOTES.open);
    // The click sent the branch, so it is on GitHub now, and the PR is still closed.
    expect(w.remoteBranches()).toContain(STORY_BRANCH);
    const failed = state()?.note;
    expect(failed).toContain(PR_NOTES.open);
    await nextPoll();
    await nextPoll();
    expect(state()).toMatchObject({ create: true, note: failed });
    await w.gh.change((s) => void delete s.createFails);
    await createPr();
    expect(state()).toMatchObject({ create: false, note: null, status: { state: "open" } });
  });

  /** Create PR clicked for the closed PR; its branch is sent, and GitHub refuses the new PR. */
  const refused = async () => {
    await deleted();
    await nextPoll();
    await w.gh.change((s) => void (s.createFails = "HTTP 502"));
    await expect(w.prs.createPr(w.repo.main, "STORY-1")).rejects.toThrow(PR_NOTES.open);
    expect(w.remoteBranches()).toContain(STORY_BRANCH);
  };
  const stillAsked = { create: true, note: PR_NOTES.stillClosed, status: { state: "closed" } };

  it("still offers Create PR after a restart when GitHub refused the new PR, until one opens (BUG-130)", async () => {
    await refused();
    await w.restart();
    expect(state()).toMatchObject(stillAsked);
    await nextPoll();
    await w.restart();
    expect(state()).toMatchObject(stillAsked);
    await w.gh.change((s) => void delete s.createFails);
    await createPr();
    expect(await ghPrs()).toHaveLength(2);
    expect(state()).toMatchObject({ create: false, note: null, status: { state: "open" } });
    // Closed by the user, its branch there: that PR never needed a new one.
    await w.gh.change((s) => void (s.prs.find((pr) => pr.state === "OPEN")!.state = "CLOSED"));
    await w.restart();
    expect(state()).toMatchObject({ create: false, note: null, status: { state: "closed" } });
  });

  it.each([
    ["while Featra ran", async () => {}],
    ["while Featra was closed", () => w.restart()],
  ])("offers none for that PR once it was reopened %s, and closed again by the user (BUG-130)", async (_, since) => {
    await refused();
    await w.gh.change((s) => void (s.prs[0]!.state = "OPEN"));
    await since();
    await nextPoll();
    expect(state()).toMatchObject({ create: false, note: null, status: { state: "open" } });
    await w.gh.change((s) => void (s.prs[0]!.state = "CLOSED"));
    await nextPoll();
    await w.restart();
    expect(state()).toMatchObject({ create: false, note: null, status: { state: "closed" } });
  });

  it("sees the PR reopened after a restart too, when GitHub had refused the new one (BUG-130)", async () => {
    await refused();
    await w.restart();
    await w.gh.change((s) => void (s.prs[0]!.state = "OPEN"));
    await nextPoll();
    expect(state()).toMatchObject({ create: false, note: null, status: { state: "open" } });
  });

  it("takes over a PR that was reopened on GitHub meanwhile, and opens no other", async () => {
    await deleted();
    const old = (await w.read()).pr;
    await nextPoll();
    expect(state()?.create).toBe(true);
    w.repo.git(w.tree, "push", "-q", "origin", STORY_BRANCH);
    await w.gh.change((s) => void (s.prs[0]!.state = "OPEN"));
    await createPr();
    expect(await ghPrs()).toHaveLength(1);
    expect((await w.read()).pr).toBe(old);
    expect(state()).toMatchObject({ create: false, note: null, status: { state: "open" } });
  });

  it("takes the message and Create PR away once the branch is back, and sees the PR reopened after that", async () => {
    await deleted();
    await nextPoll();
    expect(state()?.create).toBe(true);
    w.repo.git(w.tree, "push", "-q", "origin", STORY_BRANCH);
    await nextPoll();
    expect(state()).toMatchObject({ create: false, note: null, status: { state: "closed" } });
    await w.gh.change((s) => void (s.prs[0]!.state = "OPEN"));
    await nextPoll();
    expect(state()).toMatchObject({ create: false, note: null, status: { state: "open" } });
  });

  it("offers nothing and says nothing for a PR closed while its branch is still there", async () => {
    await w.start();
    await w.move("In Review");
    await w.gh.change((s) => void (s.prs[0]!.state = "CLOSED"));
    await nextPoll();
    expect(state()).toMatchObject({ create: false, note: null, status: { state: "closed" } });
    await expect(w.prs.createPr(w.repo.main, "STORY-1")).rejects.toThrow(PR_REFUSALS.hasPr);
  });

  it("offers Create PR once the branch of a PR read as closed before is deleted", async () => {
    await w.start();
    await w.move("In Review");
    await w.gh.change((s) => void (s.prs[0]!.state = "CLOSED"));
    await nextPoll();
    expect(state()?.create).toBe(false);
    deleteBranch();
    await nextPoll();
    expect(state()).toMatchObject({ create: true, note: PR_NOTES.goneAndClosed(STORY_BRANCH) });
  });

  it("isn't taken for gone while GitHub can't say", async () => {
    await w.start();
    await w.move("In Review");
    await w.gh.change((s) => void (s.prs[0]!.state = "CLOSED"));
    await nextPoll();
    await rename(w.remote, `${w.remote}-away`);
    await nextPoll();
    expect(state()).toMatchObject({ create: false, note: null, status: { state: "closed" } });
    await rename(`${w.remote}-away`, w.remote);
  });

  it("has the checks of its closed PR read once, though the PR is read again", async () => {
    await w.start({ yaml: "checksWhere: ci\n" });
    await w.move("In Review");
    const headSha = w.repo.git(w.tree, "rev-parse", "HEAD").trim();
    deleteBranch();
    await w.gh.change((s) => void Object.assign(s.prs[0]!, { state: "CLOSED", headSha }));
    await nextPoll();
    const [views, checks] = [(await w.callsOf("pr view")).length, (await w.callsOf("pr checks")).length];
    await nextPoll();
    expect((await w.callsOf("pr view")).length).toBeGreaterThan(views);
    expect((await w.callsOf("pr checks")).length).toBe(checks);
  });

  it("isn't spoken of once GitHub can be read again, when its PR went into another branch", async () => {
    w.onMerged = async () => "release/1";
    await deleted("MERGED");
    await nextPoll();
    expect(state()?.elsewhere).toBe("release/1");
    await w.gh.change((s) => void (s.viewFails = "error connecting to api.github.com"));
    await newCommits();
    await w.gh.change((s) => void delete s.viewFails);
    await nextPoll();
    expect(state()).toMatchObject({ create: true, elsewhere: "release/1", note: null });
  });

  it("no longer says why Create PR failed once the PR is reopened on GitHub, also with commits not sent yet", async () => {
    await deleted();
    await nextPoll();
    await w.gh.change((s) => void (s.createFails = "HTTP 502"));
    await expect(w.prs.createPr(w.repo.main, "STORY-1")).rejects.toThrow(PR_NOTES.open);
    expect(state()?.note).toContain(PR_NOTES.open);
    w.repo.commit(w.tree, "Not sent yet");
    await w.gh.change((s) => {
      s.prs[0]!.state = "OPEN";
      delete s.prs[0]!.headSha;
    });
    await nextPoll();
    expect(state()).toMatchObject({ create: false, note: null, status: { state: "open" } });
  });

  it("takes Merge off the card and the row while the PR is closed for it, and brings it back once it is reopened", async () => {
    const merge = async () => {
      const scan = (await w.watches.scan(w.repo.main))!;
      const rows = w.prs.decorate(w.repo.main, scan.list).epics.flatMap((e) => e.features.flatMap((f) => f.stories));
      const card = cardViewIn(scan, "STORY-1", undefined, state());
      return [card?.mergeable === true, rows.find((r) => r.id === "STORY-1")?.mergeable];
    };
    await deleted();
    const { config } = (await w.watches.scan(w.repo.main))!.collected;
    const passed = { passed: true, acs: [], head: w.repo.git(w.tree, "rev-parse", "HEAD").trim() };
    await w.repo.write(
      w.tree,
      withCheckEvidence(await w.read(), config, passed, "system", w.clock.now().toISOString()),
    );
    await w.settle();
    expect(await merge()).toEqual([true, true]);
    await nextPoll();
    expect(state()?.create).toBe(true);
    expect(await merge()).toEqual([false, false]);
    w.repo.git(w.tree, "push", "-q", "origin", STORY_BRANCH);
    await w.gh.change((s) => void (s.prs[0]!.state = "OPEN"));
    await nextPoll();
    expect(state()?.status?.state).toBe("open");
    expect(await merge()).toEqual([true, true]);
  });

  it("takes a failed push off the card once the PR has the branch's commits, whoever sent them", async () => {
    await w.start();
    await w.move("In Review");
    const away = `${w.remote}-away`;
    w.repo.git(w.repo.main, "config", "remote.origin.pushurl", away);
    await newCommits();
    expect(state()?.note).toContain(PR_NOTES.push);
    w.repo.git(w.repo.main, "config", "--unset", "remote.origin.pushurl");
    w.repo.git(w.tree, "push", "-q", "origin", STORY_BRANCH);
    const headSha = w.repo.git(w.tree, "rev-parse", "HEAD").trim();
    await w.gh.change((s) => void (s.prs[0]!.headSha = headSha));
    await nextPoll();
    expect(state()?.note ?? null).toBeNull();
  });
});
