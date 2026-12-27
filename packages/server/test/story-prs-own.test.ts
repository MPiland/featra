/**
 * BUG-97: what Featra opens by itself, it opens only while the story is owed it, once, and beside no PR the user made.
 * The real detection, poller, settings, card lane, git and its hooks; only `gh`, the remote and the clock are stood in
 * for.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { heldStory, mergedStory, parseCard, serializeCard, type Card } from "@featra/work-format";
import { PR_NOTES } from "../src/github-prs.ts";
import { PR_REFUSALS } from "../src/story-pr-open.ts";
import { MORE, moreStories, pushHook } from "./push-hook.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";
import { comeBack } from "./sign-in-trouble.ts";
import { FEATURE_BRANCH, prWorld, STORY_BRANCH, storyCard } from "./story-prs-world.ts";
import { until } from "./until.ts";

// The repository's own pre-push hook must run, also under the pre-commit hook's `-c core.hooksPath`.
withoutInheritedGitConfig();
const w = prWorld();
const AT = "2026-11-12T09:00:00Z";
const PR = "https://github.com/acme/app/pull/1";
const prOf = (id = "STORY-1") => w.prs.prState(w.repo.main, id);
const opened = () => w.callsOf("api");
const nextPoll = async () => {
  w.clock.advance(120_000);
  await w.settle();
  await w.settle();
};
const cardFile = () => join(w.tree, ".featra", "cards", "STORY-1-card.md");
const theirs = (base: string, number = 14) => ({
  number,
  url: `https://github.com/acme/app/pull/${number}`,
  head: STORY_BRANCH,
  base,
  state: "OPEN" as const,
});

/** STORY-1 owed a PR while signed out, with GitHub back since; its next poll opens it. */
async function owedOne() {
  await w.start({ gh: { signedIn: false } });
  await w.move("In Review");
  await comeBack(w.gh, w.detection);
}

describe("a project the user removes while its PRs open (BUG-97)", () => {
  it("has none of the PRs it is owed opened after that", async () => {
    await w.start({ status: "In Review", gh: { signedIn: false } });
    await moreStories(w);
    const hook = pushHook(w, { hold: true });
    await comeBack(w.gh, w.detection);
    w.clock.advance(120_000);
    await until(() => hook.count() === 1);
    w.allowed.set([]);
    hook.release();
    await w.settle();
    expect(hook.count()).toBe(1);
    expect(await opened()).toEqual([]);
  });
});

describe("a PR the user opened from the story's branch (BUG-97)", () => {
  it("into another branch gets no second one beside it by itself, and the card says so", async () => {
    await w.start({ gh: { prs: [theirs("main")], next: 15 } });
    const hook = pushHook(w);
    await w.move("In Review");
    await nextPoll();
    expect(await opened()).toEqual([]);
    expect(hook.count()).toBe(0);
    expect((await w.read()).pr).toBeNull();
    expect(prOf()).toMatchObject({
      create: true,
      note: "Its branch has PR #14 into main, so Featra didn't open another.",
    });
    await w.prs.createPr(w.repo.main, "STORY-1");
    expect((await w.read()).pr).toBe("https://github.com/acme/app/pull/15");
  });

  it("isn't mistaken for a fork's of the same name", async () => {
    await w.start({ gh: { prs: [{ ...theirs(FEATURE_BRANCH), headOwner: "someone" }], next: 15 } });
    await w.move("In Review");
    expect((await w.read()).pr).toBe("https://github.com/acme/app/pull/15");
  });

  it("is put on the card though its branch on GitHub is ahead, and the card says it is", async () => {
    await w.start({ gh: { prs: [theirs(FEATURE_BRANCH)], next: 15 } });
    const hook = pushHook(w);
    const ahead = w.repo.git(w.tree, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "Theirs").trim();
    w.repo.git(w.repo.main, "push", "-q", "--no-verify", "origin", `${ahead}:refs/heads/${STORY_BRANCH}`);
    await w.move("In Review");
    expect((await w.read()).pr).toBe(theirs(FEATURE_BRANCH).url);
    expect(prOf()).toMatchObject({ note: PR_NOTES.behind, status: { state: "open" } });
    expect(hook.count()).toBe(0);
  });

  it("says nothing of a push to it that was stopped", async () => {
    await w.start({ gh: { prs: [theirs(FEATURE_BRANCH)], next: 15 } });
    w.repo.git(w.repo.main, "push", "-q", "origin", `${STORY_BRANCH}:refs/heads/${STORY_BRANCH}`);
    w.repo.commit(w.tree, "More");
    const hook = pushHook(w, { hold: true });
    await w.repo.write(w.tree, storyCard("In Review"));
    await until(() => hook.count() === 1);
    // It is on the card already, so a merge needn't wait for what is sent now.
    expect(w.prs.prOpening(w.repo.main, "STORY-1")).toBe(false);
    await w.prs.stopOpening(w.repo.main, "STORY-1");
    hook.release();
    expect((await w.read()).pr).toBe(theirs(FEATURE_BRANCH).url);
    expect(prOf()?.note ?? null).toBeNull();
  });

  it("clears why Featra opened none, once it is on the card", async () => {
    await w.start({ gh: { prs: [theirs("main")], next: 15 } });
    await w.move("In Review");
    expect(prOf()?.note).toBe(PR_NOTES.elsewhere(14, "main"));
    await w.move("In Review", { pr: theirs("main").url });
    expect(prOf()?.note ?? null).toBeNull();
  });

  it("clears why Featra opened none, also when it is put on the card as Featra tries again", async () => {
    await w.start({ gh: { createFails: "HTTP 502: Bad Gateway" } });
    await w.move("In Review");
    expect(prOf()?.note).toMatch(/^Couldn't open the PR/);
    const text = serializeCard(storyCard("In Review", { pr: theirs("main").url }));
    await w.gh.change((s) => void (s.whileListing = { file: cardFile(), text }));
    await nextPoll();
    expect((await w.read()).pr).toBe(theirs("main").url);
    expect(await opened()).toHaveLength(1);
    expect(prOf()?.note ?? null).toBeNull();
  });
});

describe("a push that fails after the user put a PR on the card (BUG-97)", () => {
  it("leaves no note that the branch couldn't be sent", async () => {
    await w.start();
    const hook = pushHook(w, { hold: true, body: "exit 1" });
    await w.repo.write(w.tree, storyCard("In Review"));
    await until(() => hook.count() === 1);
    await w.repo.write(w.tree, storyCard("In Review", { pr: theirs("main").url }));
    hook.release();
    await w.settle();
    await w.settle();
    expect((await w.read()).pr).toBe(theirs("main").url);
    expect(prOf()?.note ?? null).toBeNull();
  });
});

const held = (extra: Partial<Card> = {}) => heldStory(storyCard("In Review", extra), true, "user", AT);

describe("a story that stops being owed a PR as it opens (BUG-97)", () => {
  const changes: Record<string, () => { file: string; text: string }> = {
    "put on hold": () => ({ file: cardFile(), text: serializeCard(held()) }),
    "sent back": () => ({ file: cardFile(), text: serializeCard(storyCard("In Progress")) }),
    "in a project whose setting is off": () => ({
      file: join(w.repo.main, ".featra", "config.yaml"),
      text: "version: 1\nopenStoryPrs: false\n",
    }),
  };

  it.each(Object.keys(changes))("isn't pushed when it was %s after Featra looked", async (what) => {
    await owedOne();
    const hook = pushHook(w);
    await w.gh.change((s) => void (s.whileListing = changes[what]!()));
    await nextPoll();
    expect(hook.count()).toBe(0);
    expect(await opened()).toEqual([]);
    expect(prOf()?.note ?? null).toBeNull();
  });

  it("gets none when it was put on hold during the push", async () => {
    await owedOne();
    const from = join(w.repo.root, "held.md");
    await writeFile(from, serializeCard(held()));
    const [copy, onto] = [from, cardFile()].map((p) => p.replaceAll("\\", "/"));
    const hook = pushHook(w, { body: `cp "${copy}" "${onto}"` });
    await nextPoll();
    expect(hook.count()).toBe(1);
    expect(await opened()).toEqual([]);
  });

  it("gets none, and no note, when that was while another story's was being sent", async () => {
    await w.start({ status: "In Review", gh: { signedIn: false } });
    const trees = await moreStories(w);
    await w.settle();
    const hook = pushHook(w, { hold: true });
    await comeBack(w.gh, w.detection);
    w.clock.advance(120_000);
    await until(() => hook.count() === 1);
    await w.gh.change((s) => void s.prs.push({ ...theirs(FEATURE_BRANCH), head: MORE["STORY-2"] }));
    await w.repo.write(trees["STORY-2"], held({ id: "STORY-2", branch: MORE["STORY-2"] }));
    await w.repo.write(trees["STORY-3"], storyCard("In Progress", { id: "STORY-3", branch: MORE["STORY-3"] }));
    hook.release();
    await w.settle();
    expect(hook.count()).toBe(1);
    expect(parseCard(await w.repo.read(trees["STORY-2"], "STORY-2")).pr).toBeNull();
    expect(prOf("STORY-3")?.note ?? null).toBeNull();
  });

  it("isn't given the PR on its card when it was merged as GitHub opened it", async () => {
    await owedOne();
    const merged: Card = mergedStory(storyCard("In Review"), FEATURE_BRANCH, "system", AT);
    await w.gh.change((s) => void (s.whileCreating = { file: cardFile(), text: serializeCard(merged) }));
    await nextPoll();
    expect(await opened()).toHaveLength(1);
    expect((await w.read()).pr).toBeNull();
  });
});

describe("what Featra sends by itself (BUG-97)", () => {
  it("is sent once when a poll comes while the story's move into review is still sending it", async () => {
    await w.start();
    const hook = pushHook(w, { hold: true });
    await w.repo.write(w.tree, storyCard("In Review"));
    await until(() => hook.count() === 1);
    const looks = (await w.callsOf("pr list")).length;
    await w.prs.refresh(w.repo.main);
    hook.release();
    await w.settle();
    expect((await w.read()).pr).toBe(PR);
    expect(hook.count()).toBe(1);
    // One look after the push; a second opening would have looked for itself.
    expect((await w.callsOf("pr list")).length).toBe(looks + 1);
    expect(await opened()).toHaveLength(1);
  });

  it("is sent once when the user clicks Create PR while it is being sent", async () => {
    await owedOne();
    const hook = pushHook(w, { hold: true });
    w.clock.advance(120_000);
    await until(() => hook.count() === 1);
    const looks = (await w.callsOf("pr list")).length;
    const clicked = w.prs.createPr(w.repo.main, "STORY-1").then(
      () => null,
      (err: Error) => err.message,
    );
    // Time enough for a click that doesn't wait to look for the PR itself.
    for (let i = 0; i < 3; i++) await w.prs.refresh(w.repo.main);
    hook.release();
    // A click that comes after the PR is on the card is told so.
    expect([null, PR_REFUSALS.hasPr]).toContain(await clicked);
    await w.settle();
    expect(hook.count()).toBe(1);
    expect((await w.callsOf("pr list")).length).toBe(looks + 1);
    expect(await opened()).toHaveLength(1);
  });

  it("isn't sent again when GitHub has the commit already", async () => {
    await w.start({ gh: { createFails: "HTTP 502: Bad Gateway" } });
    const hook = pushHook(w);
    await w.move("In Review");
    const runs = hook.runs();
    await nextPoll();
    expect((await opened()).length).toBe(2);
    expect(hook.count()).toBe(1);
    expect(hook.runs()).toBe(runs);
  });

  it("gets no PR while GitHub can't say whether one was opened during the push", async () => {
    await w.start({ gh: { failFrom: { "pr list": 3 } } });
    const hook = pushHook(w);
    await w.move("In Review");
    expect(hook.count()).toBe(1);
    expect(prOf()?.note).toBe(PR_NOTES.unread);
    expect(await opened()).toEqual([]);
  });

  it("isn't sent while GitHub can't say whether the story's PR was closed", async () => {
    await w.start({ gh: { failFrom: { "pr list": 2 } } });
    const hook = pushHook(w);
    await w.move("In Review");
    expect(prOf()?.note).toBe(PR_NOTES.unread);
    expect(hook.count()).toBe(0);
    expect(await opened()).toEqual([]);
  });
});
