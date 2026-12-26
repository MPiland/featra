/**
 * BUG-97: a story in review with no PR is owed one, and gets it by itself once GitHub answers: after a sign-in, a
 * restart, or a try that failed. Until then its card says what is needed. The real detection, poller, settings, card
 * lane and git; only `gh`, the remote and the clock are stood in for.
 */
import { describe, expect, it } from "vitest";
import { CANCELLED, heldStory, mergedStory } from "@featra/work-format";
import { PR_NOTES } from "../src/github-prs.ts";
import { openStoryPr } from "../src/story-pr-open.ts";
import { FAKE_GH_TIMEOUT_MS } from "./fake-gh.ts";
import { comeBack, goWrong, OFFLINE } from "./sign-in-trouble.ts";
import { FEATURE_BRANCH, prWorld, STORY_BRANCH, storyCard } from "./story-prs-world.ts";

const w = prWorld();
const PR = "https://github.com/acme/app/pull/1";
const SIGN_IN = "Its PR isn't open yet. Sign in to GitHub first: run gh auth login.";
const prOf = (id = "STORY-1") => w.prs.prState(w.repo.main, id);
/** The next poll, past the settings' memory of what GitHub answered. */
const nextPoll = async () => {
  w.clock.advance(120_000);
  await w.settle();
  await w.settle();
};
const opened = () => w.callsOf("api");
const tipOf = (cwd: string, ref: string) => w.repo.git(cwd, "rev-parse", ref).trim();

describe("a story moved into review while signed out (BUG-97)", () => {
  it("says on its card that its PR needs a sign-in, and gets the PR after it without a click", async () => {
    await w.start({ gh: { signedIn: false } });
    await w.move("In Review");
    expect(prOf()).toEqual({ status: null, create: false, opening: false, note: SIGN_IN });
    expect(w.remoteBranches()).toEqual([]);
    await comeBack(w.gh, w.detection);
    await nextPoll();
    expect((await w.read()).pr).toBe(PR);
    expect(prOf()).toMatchObject({ note: null, status: { state: "open" } });
    expect(await opened()).toHaveLength(1);
  });

  it("says to install gh when it isn't there, and that Featra tries again when GitHub gives no clear answer", async () => {
    await w.start({ gh: { signedIn: false } });
    await w.move("In Review");
    await goWrong("not installed", w.gh, w.detection);
    await nextPoll();
    expect(prOf()?.note).toBe("Its PR isn't open yet. Install the GitHub CLI (gh) and sign in to GitHub first.");
    await comeBack(w.gh, w.detection);
    await w.gh.change((s) => void (s.authFails = OFFLINE));
    await nextPoll();
    expect(prOf()?.note).toBe(
      "Its PR isn't open yet. Couldn't check GitHub. Trying again. If this goes on, run gh auth login.",
    );
  });

  it("says nothing in a project with no GitHub remote, which has no PRs", async () => {
    await w.start({ remote: false });
    await w.move("In Review");
    expect(prOf()).toBeUndefined();
  });

  it("has its new commits sent to the PR it has already", async () => {
    await w.start();
    await w.moveOn("In Review");
    await w.moveOn("In Progress");
    await goWrong("signed out", w.gh, w.detection);
    await nextPoll();
    w.repo.commit(w.tree, "Fixed");
    await w.moveOn("In Review");
    expect(tipOf(w.remote, STORY_BRANCH)).not.toBe(tipOf(w.tree, "HEAD"));
    await comeBack(w.gh, w.detection);
    await nextPoll();
    expect(tipOf(w.remote, STORY_BRANCH)).toBe(tipOf(w.tree, "HEAD"));
    expect(await opened()).toHaveLength(1);
  });
});

describe("an owed PR and a restart of Featra (BUG-97)", () => {
  it("is still owed, and opens once GitHub answers", async () => {
    await w.start({ gh: { signedIn: false } });
    await w.move("In Review");
    await w.restart();
    expect(prOf()?.note).toBe(SIGN_IN);
    await comeBack(w.gh, w.detection);
    await nextPoll();
    expect((await w.read()).pr).toBe(PR);
  });
});

describe("a PR that couldn't be opened (BUG-97)", () => {
  it("is tried again at each poll until it opens, and its branch is sent once", async () => {
    await w.start({ gh: { createFails: "HTTP 502: Bad Gateway" } });
    await w.move("In Review");
    const pushedOnce = w.repo.git(w.remote, "reflog", "show", STORY_BRANCH).trim();
    const failed = "Couldn't open the PR: HTTP 502: Bad Gateway";
    expect(prOf()).toEqual({ status: null, create: true, opening: false, note: failed });
    const tries = (await opened()).length;
    await nextPoll();
    expect((await opened()).length).toBeGreaterThan(tries);
    expect(prOf()?.note).toBe(failed);
    expect(w.repo.git(w.remote, "reflog", "show", STORY_BRANCH).trim()).toBe(pushedOnce);
    await w.gh.change((s) => delete s.createFails);
    await nextPoll();
    expect((await w.read()).pr).toBe(PR);
    expect(prOf()?.note).toBeNull();
  });

  it("isn't opened while GitHub can't say whether there is one, and says so", async () => {
    await w.start({ gh: { listFails: "error connecting to api.github.com" } });
    await w.move("In Review");
    expect(prOf()).toMatchObject({ create: true, note: PR_NOTES.unread });
    expect(w.remoteBranches()).toEqual([]);
    expect(await opened()).toEqual([]);
    await w.gh.change((s) => delete s.listFails);
    await nextPoll();
    expect((await w.read()).pr).toBe(PR);
  });
});

/** STORY-1 in review with no PR on its card, whose branch has a PR in `state` at `headSha`, the branch's by default. */
const lostIts = async (state: "CLOSED" | "MERGED", headSha?: string) => {
  await w.start({ yaml: "openStoryPrs: false\n", status: "In Review" });
  const head = headSha ?? tipOf(w.tree, "HEAD");
  const pr = { number: 14, url: "https://github.com/acme/app/pull/14", head: STORY_BRANCH, base: FEATURE_BRANCH };
  await w.gh.change((s) => {
    s.prs = [{ ...pr, state, headSha: head }];
    s.next = 15;
  });
  await w.settings.set(w.repo.main, { openStoryPrs: true });
  await nextPoll();
};

describe("a PR the user closed on GitHub (BUG-97)", () => {
  it.each(["CLOSED", "MERGED"] as const)("isn't replaced by itself when it is %s at the same commit", async (state) => {
    await lostIts(state);
    expect(await opened()).toEqual([]);
    expect(w.remoteBranches()).toEqual([]);
    expect((await w.read()).pr).toBeNull();
    expect(prOf()).toEqual({ status: null, create: true, opening: false, note: PR_NOTES.closed });
    // Nothing more is coming, so a merge doesn't wait for it.
    expect(w.prs.prComing(w.repo.main, "STORY-1")).toBe(false);
    await w.prs.createPr(w.repo.main, "STORY-1");
    await w.settle();
    expect((await w.read()).pr).toBe("https://github.com/acme/app/pull/15");
  });

  it("doesn't stop a PR for newer commits", async () => {
    await lostIts("CLOSED", "a".repeat(40));
    expect((await w.read()).pr).toBe("https://github.com/acme/app/pull/15");
  });
});

describe("a story owed no PR (BUG-97)", () => {
  const at = "2026-11-12T09:00:00Z";
  const cards = {
    Done: storyCard("Done"),
    Cancelled: storyCard(CANCELLED),
    "on hold": heldStory(storyCard("In Review"), true, "user", at),
    "already merged": mergedStory(storyCard("In Review"), FEATURE_BRANCH, "system", at),
  };
  it.each(Object.entries(cards))("gets none when it is %s", async (_, card) => {
    await w.start({ status: "Done" });
    await w.repo.write(w.tree, card);
    await w.settle();
    await nextPoll();
    expect(await opened()).toEqual([]);
    expect(w.remoteBranches()).toEqual([]);
    expect(prOf()?.note ?? null).toBeNull();
  });

  it("gets it once its hold is lifted", async () => {
    await w.start({ status: "Done" });
    const held = heldStory(storyCard("In Review"), true, "user", at);
    await w.repo.write(w.tree, held);
    await nextPoll();
    expect(await opened()).toEqual([]);
    await w.repo.write(w.tree, heldStory(held, false, "user", at));
    await nextPoll();
    expect((await w.read()).pr).toBe(PR);
  });

  it("gets none once the setting is turned off, though it was owed one", async () => {
    await w.start({ gh: { signedIn: false } });
    await w.move("In Review");
    await w.settings.set(w.repo.main, { openStoryPrs: false });
    await comeBack(w.gh, w.detection);
    await nextPoll();
    expect(await opened()).toEqual([]);
    expect(prOf()).toEqual({ status: null, create: true, opening: false, note: null });
  });
});

describe("several stories owed a PR at the first read (BUG-97)", () => {
  it("get theirs one after another, and one that fails holds up none", async () => {
    // STORY-2's remote branch has a commit its own lacks, so its push is refused.
    const branches = { "STORY-2": "featra/story-2-more", "STORY-3": "featra/story-3-last" };
    await w.start({ status: "In Review", gh: { signedIn: false } });
    const trees = Object.entries(branches).map(([id, branch]) => {
      const tree = w.repo.worktree(branch, id.toLowerCase(), FEATURE_BRANCH);
      return { id, branch, tree };
    });
    for (const { id, branch, tree } of trees) await w.repo.write(tree, storyCard("In Review", { id, branch }));
    await w.repo.commitOn(FEATURE_BRANCH, async () => {}, "elsewhere");
    w.repo.git(w.repo.main, "push", "-q", "origin", `${FEATURE_BRANCH}:${branches["STORY-2"]}`);
    await comeBack(w.gh, w.detection);
    await nextPoll();
    const { prs } = await w.gh.load();
    expect(prs.map((p) => p.head).toSorted()).toEqual([STORY_BRANCH, branches["STORY-3"]].toSorted());
    expect(prOf("STORY-2")?.note).toMatch(/^Couldn't send the story's branch to GitHub/);
  });
});

describe("git that can't list the remotes (BUG-97)", () => {
  it("is said as that, not as a project with no GitHub remote", async () => {
    await w.start({ yaml: "openStoryPrs: false\n" });
    await w.move("In Review");
    const options = { own: false, stopped: () => false };
    const git = {
      gitCommand: "git-that-is-not-installed",
      ghCommand: w.gh.command,
      ghTimeoutMs: FAKE_GH_TIMEOUT_MS,
    };
    expect(await openStoryPr(w.watches.scan, w.repo.main, "STORY-1", options, git)).toBe(PR_NOTES.remotes);
  });
});
