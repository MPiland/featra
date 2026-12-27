/**
 * STORY-11 AC1, AC2: Featra tells whether GitHub is usable for a project, and a story moving into review has its branch
 * pushed and its PR opened through the user's `gh` (or adopts the open one); with the setting off, the card offers
 * Create PR instead. Real repository, watches, lane and rules; GitHub, the remote and the clock are faked.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GITHUB_COPY, recordAcceptance, serializeCard } from "@featra/work-format";
import { detectGithubUse } from "../src/github-detect.ts";
import { PR_NOTES } from "../src/github-prs.ts";
import { REFUSED_COPY } from "../src/remote-refusal.ts";
import { PR_REFUSALS } from "../src/story-prs.ts";
import { FAKE_GH_TIMEOUT_MS } from "./fake-gh.ts";
import { FEATURE_BRANCH, prWorld, STORY_BRANCH, storyCard } from "./story-prs-world.ts";

const w = prWorld();
const prOf = () => w.prs.prState(w.repo.main, "STORY-1");

describe("GitHub usable or local mode (AC1)", () => {
  it("is usable with a GitHub remote and a signed-in gh", async () => {
    await w.start();
    expect(await detectGithubUse(w.repo.main, { ghCommand: w.gh.command, ghTimeoutMs: FAKE_GH_TIMEOUT_MS })).toEqual({
      usable: true,
      missing: null,
    });
    expect((await w.settings.load(w.repo.main)).github).toEqual({ usable: true, missing: null });
  });

  it("says in one line what is missing: the remote, gh, or its sign-in", async () => {
    await w.start({ remote: false, gh: { signedIn: false } });
    expect(await detectGithubUse(w.repo.main, { ghCommand: w.gh.command, ghTimeoutMs: FAKE_GH_TIMEOUT_MS })).toEqual({
      usable: false,
      missing: GITHUB_COPY.noRemote,
    });
    w.repo.git(w.repo.main, "remote", "add", "origin", w.remote);
    expect(
      await detectGithubUse(w.repo.main, { ghCommand: "gh-that-is-not-installed", ghTimeoutMs: FAKE_GH_TIMEOUT_MS }),
    ).toEqual({
      usable: false,
      missing: GITHUB_COPY.noGh,
    });
    expect(await detectGithubUse(w.repo.main, { ghCommand: w.gh.command, ghTimeoutMs: FAKE_GH_TIMEOUT_MS })).toEqual({
      usable: false,
      missing: GITHUB_COPY.signedOut,
    });
    // Only how `gh auth status` ended is read; nothing it prints is kept. Spec change (BUG-92): only the account gh uses is
    // asked about, so another stored one can't fail it.
    expect(await w.callsOf("auth status")).toEqual([["auth", "status", "--active", "--hostname", "github.com"]]);
  });

  it("shows the missing line in Project settings and does nothing in local mode", async () => {
    await w.start({ gh: { signedIn: false } });
    expect((await w.settings.load(w.repo.main)).github).toEqual({ usable: false, missing: GITHUB_COPY.signedOut });
    await w.move("In Review");
    expect(w.remoteBranches()).toEqual([]);
    expect((await w.read()).pr).toBeNull();
    // Spec change (BUG-97): the card of a story owed a PR says what GitHub needs; it said nothing before.
    const note = "Its PR isn't open yet. Sign in to GitHub first: run gh auth login.";
    expect(prOf()).toEqual({ status: null, create: false, opening: false, note });
    expect(await w.callsOf("api")).toEqual([]);
    await expect(w.prs.createPr(w.repo.main, "STORY-1")).rejects.toThrow(GITHUB_COPY.signedOut);
  });
});

describe("a story moving into review (AC2)", () => {
  it("pushes its branch and opens its PR against the feature branch, recorded by system", async () => {
    await w.start();
    expect(prOf()).toBeUndefined();
    await w.move("In Review");
    expect(w.remoteBranches()).toEqual(expect.arrayContaining([FEATURE_BRANCH, STORY_BRANCH]));
    const [created] = await w.callsOf("api");
    expect(created).toEqual(["api", "repos/{owner}/{repo}/pulls", "--method", "POST", "--input", "-"]);
    const [pr] = (await w.gh.load()).prs;
    expect(pr).toMatchObject({ head: STORY_BRANCH, base: FEATURE_BRANCH, title: "STORY-1: Open a PR" });
    expect(pr?.body).toContain("As a user, I want a PR.");
    expect(pr?.body).toContain("- [ ] It opens");
    const story = await w.read();
    expect(story.pr).toBe("https://github.com/acme/app/pull/1");
    expect(story.history.at(-1)).toMatchObject({ field: "pr", to: story.pr, by: "system" });
    expect(story.history.filter((e) => e.field === "pr")).toHaveLength(1);
    expect(prOf()).toMatchObject({ status: { state: "open" }, create: false, opening: false, note: null });
  });

  it("opens it when a scan caught the card mid-write on its way into review (BUG-23)", async () => {
    await w.start();
    await w.moveCaughtMidWrite("In Review");
    expect((await w.read()).pr).toBe("https://github.com/acme/app/pull/1");
    expect(w.remoteBranches()).toEqual(expect.arrayContaining([FEATURE_BRANCH, STORY_BRANCH]));
  });

  it("pushes again when a scan caught the card mid-write on its way back into review (BUG-23)", async () => {
    await w.start();
    await w.moveOn("In Review");
    await w.moveOn("In Progress");
    w.repo.commit(w.tree, "B");
    await w.moveCaughtMidWrite("In Review");
    const tip = w.repo.git(w.tree, "rev-parse", "HEAD").trim();
    expect(w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim()).toBe(tip);
  });

  it("doesn't push again while the card can't be read past the retry, then reads the same (BUG-24 review)", async () => {
    await w.start();
    await w.moveOn("In Review");
    const pushed = w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim();
    w.repo.commit(w.tree, "B");
    const text = await w.repo.read(w.tree, "STORY-1");
    // Unreadable on both tries of a scan: shown from feature branch's Ready copy, which isn't the story's state.
    await writeFile(w.repo.file(w.tree, "STORY-1"), "");
    await w.settle();
    await writeFile(w.repo.file(w.tree, "STORY-1"), text);
    await w.settle();
    await w.settle();
    expect(w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim()).toBe(pushed);
    expect(await w.callsOf("api")).toHaveLength(1);
  });

  it("pushes again when the story's branch takes Featra's own commit, its accepted knowledge (STORY-98)", async () => {
    await w.start();
    await w.moveOn("In Review");
    w.repo.commit(w.tree, "STORY-1: knowledge accepted");
    await w.prs.pushAgain(w.repo.main, "STORY-1");
    const tip = w.repo.git(w.tree, "rev-parse", "HEAD").trim();
    expect(w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim()).toBe(tip);
    expect(await w.callsOf("api")).toHaveLength(1);
  });

  it("pushes an accepted story's commits its PR lacks at the next read, when the push after Accept failed", async () => {
    await w.start();
    await w.moveOn("In Review");
    await w.moveOn("Acceptance");
    // Accepted, its knowledge committed, and the push after Accept never got there.
    await w.repo.write(w.tree, recordAcceptance(await w.read(), true, "user", w.clock.now().toISOString()));
    w.repo.commit(w.tree, "STORY-1: knowledge accepted");
    const tip = w.repo.git(w.tree, "rev-parse", "HEAD").trim();
    expect(w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim()).not.toBe(tip);
    await w.prs.refresh(w.repo.main);
    await w.settle();
    expect(w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim()).toBe(tip);
    expect(await w.callsOf("api")).toHaveLength(1);
  });

  it("tells once, and doesn't push, when the PR has commits the accepted story's branch lacks (STORY-98)", async () => {
    await w.start();
    await w.moveOn("In Review");
    await w.moveOn("Acceptance");
    await w.repo.write(w.tree, recordAcceptance(await w.read(), true, "user", w.clock.now().toISOString()));
    w.repo.commit(w.tree, "Accepted");
    w.repo.git(w.tree, "push", "-q", "origin", `HEAD:${STORY_BRANCH}`);
    // GitHub's Update branch: the PR's branch gains a commit the worktree doesn't have.
    w.repo.commit(w.tree, "Merge the feature branch");
    w.repo.git(w.tree, "push", "-q", "origin", `HEAD:${STORY_BRANCH}`);
    w.repo.git(w.tree, "reset", "-q", "--hard", "HEAD~1");
    const remote = w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim();
    for (const _ of [1, 2]) {
      await w.prs.refresh(w.repo.main);
      await w.settle();
      expect(prOf()?.note).toBe(PR_NOTES.behind);
    }
    expect(w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim()).toBe(remote);
    // The PR's head as read, which an Accept compares a CI verdict with when the branch has no upstream.
    expect(w.prs.headOf(w.repo.main, "STORY-1", (await w.read()).pr ?? "")).toBe(remote);
    // Brought in, with a commit of its own after: pushed again, and the note goes.
    w.repo.git(w.tree, "merge", "-q", "--ff-only", remote);
    w.repo.commit(w.tree, "STORY-1: knowledge accepted");
    const tip = w.repo.git(w.tree, "rev-parse", "HEAD").trim();
    await w.prs.refresh(w.repo.main);
    await w.settle();
    expect(w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim()).toBe(tip);
    expect(prOf()?.note ?? null).toBeNull();
  });

  it("clears the note once the PR's commits are brought in, on a story not accepted (STORY-98)", async () => {
    await w.start();
    await w.moveOn("In Review");
    await w.moveOn("Acceptance");
    await w.settle();
    w.repo.commit(w.tree, "In Acceptance");
    w.repo.git(w.tree, "push", "-q", "origin", `HEAD:${STORY_BRANCH}`);
    w.repo.commit(w.tree, "Merge the feature branch");
    w.repo.git(w.tree, "push", "-q", "origin", `HEAD:${STORY_BRANCH}`);
    w.repo.git(w.tree, "reset", "-q", "--hard", "HEAD~1");
    const remote = w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim();
    await w.prs.refresh(w.repo.main);
    await w.prs.pushAgain(w.repo.main, "STORY-1");
    await w.settle();
    expect(prOf()?.note).toBe(PR_NOTES.behind);
    w.repo.git(w.tree, "merge", "-q", "--ff-only", remote);
    await w.prs.refresh(w.repo.main);
    await w.settle();
    expect(prOf()?.note ?? null).toBeNull();
    expect(w.repo.git(w.remote, "rev-parse", STORY_BRANCH).trim()).toBe(remote);
  });

  it("adopts the open PR from the story's branch instead of opening another", async () => {
    const url = "https://github.com/acme/app/pull/14";
    await w.start({
      gh: { prs: [{ number: 14, url, head: STORY_BRANCH, base: FEATURE_BRANCH, state: "OPEN" }], next: 15 },
    });
    await w.move("In Review");
    expect(await w.callsOf("api")).toEqual([]);
    expect((await w.read()).pr).toBe(url);
  });

  it("doesn't adopt a fork's branch of the same name, or a PR into another branch", async () => {
    const fork = { number: 14, url: "https://github.com/acme/app/pull/14", head: STORY_BRANCH, base: FEATURE_BRANCH };
    const elsewhere = { number: 15, url: "https://github.com/acme/app/pull/15", head: STORY_BRANCH, base: "main" };
    // By a click: Featra opens no second PR by itself (story-prs-own.test.ts, BUG-97).
    await w.start({
      yaml: "openStoryPrs: false\n",
      gh: {
        prs: [
          { ...fork, headOwner: "someone", state: "OPEN" },
          { ...elsewhere, state: "OPEN" },
        ],
        next: 16,
      },
    });
    await w.move("In Review");
    await w.prs.createPr(w.repo.main, "STORY-1");
    expect(await w.callsOf("pr list")).toContainEqual(
      expect.arrayContaining(["--head", STORY_BRANCH, "--base", FEATURE_BRANCH]),
    );
    expect(await w.callsOf("api")).toHaveLength(1);
    expect((await w.read()).pr).toBe("https://github.com/acme/app/pull/16");
  });

  it("pushes to the remote GitHub is on, whatever its name", async () => {
    await w.start({ remoteName: "upstream" });
    await w.move("In Review");
    expect(w.repo.git(w.repo.main, "remote").trim()).toBe("upstream");
    expect(w.remoteBranches()).toEqual(expect.arrayContaining([FEATURE_BRANCH, STORY_BRANCH]));
    expect((await w.read()).pr).toBe("https://github.com/acme/app/pull/1");
  });

  it("keeps the pr someone set on the card while the PR opened", async () => {
    const theirs = "https://github.com/acme/app/pull/77";
    await w.start();
    const file = join(w.tree, ".featra", "cards", "STORY-1-card.md");
    await w.gh.change((s) => {
      s.whileCreating = { file, text: serializeCard(storyCard("In Review", { pr: theirs })) };
    });
    await w.move("In Review");
    const story = await w.read();
    expect(story.pr).toBe(theirs);
    expect(story.history.some((e) => e.field === "pr" && e.by === "system")).toBe(false);
  });

  // Spec change (BUG-97): the user decided that stories already in review when Featra starts get their PR too. They were
  // left alone, with Create PR.
  it("opens the PR of a story already in review when Featra starts", async () => {
    await w.start({ status: "In Review" });
    await w.settle();
    expect(w.remoteBranches()).toEqual(expect.arrayContaining([FEATURE_BRANCH, STORY_BRANCH]));
    expect((await w.read()).pr).toBe("https://github.com/acme/app/pull/1");
    expect(await w.callsOf("api")).toHaveLength(1);
  });

  it("with the setting off pushes nothing and offers Create PR, which opens it", async () => {
    await w.start({ yaml: "openStoryPrs: false\n" });
    await w.move("In Review");
    expect(w.remoteBranches()).toEqual([]);
    expect(prOf()).toEqual({ status: null, create: true, opening: false, note: null });
    await w.prs.createPr(w.repo.main, "STORY-1");
    await w.settle();
    expect(w.remoteBranches()).toEqual(expect.arrayContaining([STORY_BRANCH]));
    expect((await w.read()).pr).toBe("https://github.com/acme/app/pull/1");
    expect(prOf()).toMatchObject({ create: false, status: { state: "open" } });
  });

  it("refuses Create PR outside review and when the story has a PR", async () => {
    await w.start({ yaml: "openStoryPrs: false\n" });
    expect(prOf()).toBeUndefined();
    await expect(w.prs.createPr(w.repo.main, "STORY-1")).rejects.toThrow(PR_REFUSALS.notReady);
    await w.move("In Review", { pr: "https://github.com/acme/app/pull/3" });
    await expect(w.prs.createPr(w.repo.main, "STORY-1")).rejects.toThrow(PR_REFUSALS.hasPr);
  });

  it("shows why it couldn't open the PR on the card and offers Create PR again", async () => {
    await w.start({ gh: { createFails: "HTTP 403: Resource not accessible" } });
    await w.move("In Review");
    expect((await w.read()).pr).toBeNull();
    expect(prOf()).toEqual({
      status: null,
      create: true,
      opening: false,
      // Spec change (BUG-97): in plain words, no longer the line gh printed.
      note: `Couldn't open the PR. ${REFUSED_COPY.permission}`,
    });
    await w.gh.change((s) => delete s.createFails);
    await w.prs.createPr(w.repo.main, "STORY-1");
    await w.settle();
    expect(prOf()).toMatchObject({ note: null, status: { state: "open" } });
  });

  it("never forces a push: a remote branch that moved on stops it with git's reason", async () => {
    await w.start();
    // The remote's copy of the story branch has a commit the worktree doesn't.
    await w.repo.commitOn(FEATURE_BRANCH, async () => {}, "elsewhere");
    w.repo.git(w.repo.main, "push", "-q", "origin", `${FEATURE_BRANCH}:${STORY_BRANCH}`);
    await w.move("In Review");
    expect(prOf()?.note).toMatch(/^Couldn't send the story's branch to GitHub/);
    expect(await w.callsOf("api")).toEqual([]);
  });
});
