/**
 * A story whose PR was merged on GitHub into another branch than its feature's (BUG-104): it isn't recorded as merged,
 * its folder and branches stay, the user is told once, and goes on with Create PR or Abandon. Real PR poller, merge,
 * abandon, settle, scanner, store and git over a bare remote; GitHub, the chats and the clock are faked.
 */
import { join } from "node:path";
import { expect, it } from "vitest";
import {
  ABANDON_MESSAGES,
  CANCELLED,
  isMerged,
  MERGE_MESSAGES,
  normalizeWorkList,
  OUTSIDE_COPY,
  serializeCard,
  setPr,
} from "@featra/work-format";
import { PR_NOTES } from "../src/github-prs.ts";
import { REFUSED_COPY } from "../src/remote-refusal.ts";
import { mergeOn } from "./bare-remote.ts";
import { MINUTE } from "./manual-clock.ts";
import { mergeOutside } from "./merge-outside.ts";
import { missing, move } from "./missing-folder.ts";
import { abandonWorld, FEATURE_BRANCH, PR, STORY_BRANCH } from "./story-abandon-world.ts";
import { rebase } from "./unfinished-states.ts";

const RELEASE = "release/1";
const NEW_PR = "https://github.com/acme/app/pull/2";
const a = abandonWorld();
const { m } = a;
const { w } = m;
const dir = () => w.repo.main;
const items = () => m.outside.watch(() => {}).items;
const told = {
  story: "STORY-1",
  notes: [`The PR was merged into ${RELEASE}, so its feature doesn't have the work.`, OUTSIDE_COPY.elsewhereNext],
};
const prState = () => w.prs.prState(dir(), "STORY-1");
/** STORY-1's PR as its Work row gets it, off the socket. */
const rowPr = async () => {
  const list = w.prs.decorate(dir(), (await w.watches.scan(dir()))!.list);
  const rows = normalizeWorkList(JSON.parse(JSON.stringify(list))).epics.flatMap((e) =>
    e.features.flatMap((f) => f.stories),
  );
  return rows.find((s) => s.id === "STORY-1")?.prStatus;
};
const onGithub = (branch: string) => w.repo.git(w.remote, "rev-parse", `refs/heads/${branch}`).trim();
const views = async () => (await w.callsOf("pr view")).length;
const merge = () => m.merges.merge(dir(), "STORY-1");

async function poll() {
  w.clock.advance(2 * MINUTE);
  await w.settle();
  await w.settle();
  await m.outside.idle();
}
/** STORY-1 is in review with its PR open and read. */
async function reviewed() {
  await a.start();
  await m.verified();
  await poll();
}
/** On GitHub, someone changes the base of STORY-1's PR to `RELEASE` and merges it; that branch's commit. */
async function elsewhere(): Promise<string> {
  w.repo.git(w.remote, "branch", RELEASE, FEATURE_BRANCH);
  const merged = mergeOn(w.repo.git, w.remote, RELEASE, STORY_BRANCH);
  await w.gh.change((s) => void Object.assign(s.prs[0]!, { base: RELEASE, state: "MERGED" }));
  return merged;
}
async function mergedElsewhere() {
  await reviewed();
  const merged = await elsewhere();
  await poll();
  return merged;
}

it("isn't recorded as merged: its folder, branches and stage stay, and the user is told which branch has it", async () => {
  await reviewed();
  const feature = m.tip(FEATURE_BRANCH);
  await elsewhere();
  await poll();
  expect(isMerged(await w.read())).toBe(false);
  expect((await w.read()).status).toBe("In Review");
  expect(m.tip(FEATURE_BRANCH)).toBe(feature);
  expect(m.treeExists()).toBe(true);
  expect(m.hasBranch(STORY_BRANCH)).toBe(true);
  expect(w.remoteBranches()).toContain(STORY_BRANCH);
  expect(items()).toMatchObject([told]);
  expect(prState()).toMatchObject({ elsewhere: RELEASE, create: true, status: { state: "merged" } });
  expect(await rowPr()).toEqual({ state: "merged", checks: "none", elsewhere: RELEASE });
  expect(m.logs).toEqual([]);
});

it("is told once, and Featra neither opens another PR by itself nor asks GitHub again", async () => {
  await mergedElsewhere();
  const asked = await views();
  await poll();
  await poll();
  expect(await views()).toBe(asked);
  await m.outside.dismiss(dir(), "STORY-1");
  // A restart knows nothing of it: one read finds it again, and what was dismissed stays so.
  await w.restart();
  await poll();
  expect(prState()).toMatchObject({ elsewhere: RELEASE, create: true });
  expect(await views()).toBe(asked + 1);
  expect(items()).toEqual([]);
  expect((await w.gh.load()).prs).toHaveLength(1);
  expect((await w.read()).pr).toBe(PR);
});

it.each(["In Review", "Done"])(
  "gets a PR into its feature on the user's click, in %s, and merges with it",
  async (at) => {
    await mergedElsewhere();
    if (at === "Done") await w.moveOn(at);
    expect(prState()?.create).toBe(true);
    await w.prs.createPr(dir(), "STORY-1");
    await poll();
    expect((await w.gh.load()).prs[1]).toMatchObject({ url: NEW_PR, base: FEATURE_BRANCH, head: STORY_BRANCH });
    expect((await w.read()).pr).toBe(NEW_PR);
    expect(prState()?.elsewhere).toBeUndefined();
    expect(prState()?.create).toBe(false);
    expect(items()).toEqual([]);
    await expect(w.prs.createPr(dir(), "STORY-1")).rejects.toThrow("already has a PR");
    await merge();
    expect(isMerged(a.cardOn(FEATURE_BRANCH)!)).toBe(true);
    expect(m.treeExists()).toBe(false);
  },
);

it("isn't offered a PR outside review, and Create PR refuses it there", async () => {
  await mergedElsewhere();
  await w.moveOn("In Progress");
  expect(prState()).toMatchObject({ elsewhere: RELEASE, create: false });
  await expect(w.prs.createPr(dir(), "STORY-1")).rejects.toThrow("Only a story in review");
  expect((await w.gh.load()).prs).toHaveLength(1);
});

it("says why Create PR failed, on the click and on the card, until the story has another PR", async () => {
  await mergedElsewhere();
  await w.gh.change((s) => void (s.createFails = "HTTP 502: Bad Gateway"));
  const failed = `${PR_NOTES.open}. ${REFUSED_COPY.offline}`;
  await expect(w.prs.createPr(dir(), "STORY-1")).rejects.toThrow(failed);
  expect(prState()).toMatchObject({ elsewhere: RELEASE, create: true, note: failed });
  await poll();
  expect(prState()).toMatchObject({ elsewhere: RELEASE, create: true, note: failed });
  expect((await w.read()).pr).toBe(PR);
  // The user opens one on GitHub themselves, and puts it on the card in place of the old one.
  await w.repo.write(w.tree, setPr(await w.read(), NEW_PR, "user", w.clock.now().toISOString()));
  await w.settle();
  // Nothing to say of the new one until it is read.
  expect(prState()).toBeUndefined();
});

it("keeps the PR someone put on the card while Create PR opened one", async () => {
  await mergedElsewhere();
  const theirs = "https://github.com/acme/app/pull/9";
  const text = serializeCard(setPr(await w.read(), theirs, "user", w.clock.now().toISOString()));
  await w.gh.change((s) => void (s.whileCreating = { file: w.repo.file(w.tree, "STORY-1"), text }));
  await w.prs.createPr(dir(), "STORY-1");
  expect((await w.read()).pr).toBe(theirs);
});

it("is refused by Merge, which names the branch, until its feature has the work", async () => {
  await mergedElsewhere();
  await expect(merge()).rejects.toThrow(MERGE_MESSAGES.prElsewhere("STORY-1", RELEASE));
  expect(isMerged(await w.read())).toBe(false);
  expect(m.treeExists()).toBe(true);
  mergeOn(w.repo.git, w.remote, FEATURE_BRANCH, RELEASE);
  await merge();
  expect(isMerged(a.cardOn(FEATURE_BRANCH)!)).toBe(true);
  expect(m.treeExists()).toBe(false);
  expect(items()).toEqual([]);
});

it.each([
  ["on GitHub", () => mergeOutside(w.repo, w.remote)],
  ["only here", () => mergeOutside(w.repo, w.repo.main)],
])("settles when its feature has the work all the same, %s", async (_, had) => {
  await reviewed();
  await elsewhere();
  had();
  await poll();
  expect(isMerged(a.cardOn(FEATURE_BRANCH)!)).toBe(true);
  expect(m.treeExists()).toBe(false);
  expect(items()).toEqual([]);
});

it("says what it waits for next, though where its PR went was dismissed", async () => {
  await mergedElsewhere();
  await m.outside.dismiss(dir(), "STORY-1");
  mergeOutside(w.repo, w.remote);
  const held = join(w.repo.root, "held");
  w.repo.git(dir(), "worktree", "add", "-q", held, FEATURE_BRANCH);
  await w.settle();
  await move(held, join(w.repo.root, "away"));
  await w.restart();
  await poll();
  expect(items()).toMatchObject([{ story: "STORY-1", notes: [missing(held), OUTSIDE_COPY.notYet] }]);
});

it("says nothing while the feature's branch on GitHub can't be read, and looks again", async () => {
  await reviewed();
  await elsewhere();
  const url = w.repo.git(dir(), "remote", "get-url", "origin").trim();
  w.repo.git(dir(), "remote", "set-url", "origin", `${url}-away`);
  await poll();
  expect(items()).toEqual([]);
  expect(prState()?.elsewhere).toBeUndefined();
  await expect(merge()).rejects.toThrow(MERGE_MESSAGES.prUnread("STORY-1"));
  expect(isMerged(await w.read())).toBe(false);
  w.repo.git(dir(), "remote", "set-url", "origin", url);
  await poll();
  expect(items()).toMatchObject([told]);
});

it("is told also while something in its folder is unfinished, not that it waits for that", async () => {
  await reviewed();
  w.repo.git(w.tree, "add", "-A");
  w.repo.git(w.tree, "commit", "-q", "-m", "its card");
  w.repo.git(w.tree, "push", "-q", "origin", STORY_BRANCH);
  rebase(m);
  await elsewhere();
  await poll();
  expect(items()).toMatchObject([told]);
  const asked = await views();
  // Nor is the feature's branch on GitHub fetched again: one that can't be would be logged.
  w.repo.git(dir(), "remote", "set-url", "origin", `${w.remote}-away`);
  await poll();
  expect(await views()).toBe(asked);
  expect(m.logs).toEqual([]);
});

it("can be abandoned, which names the commits only it has and leaves the other branch alone", async () => {
  const merged = await mergedElsewhere();
  await a.commitInTree("late.txt", "Late work");
  const warning = await a.check();
  expect(warning).toMatchObject({ pr: null, prLeft: null, branch: STORY_BRANCH });
  expect(warning.unpushed.some((line) => line.endsWith(" Late work"))).toBe(true);
  await a.abandon(true, warning.token);
  expect(a.cardOn(FEATURE_BRANCH)?.status).toBe(CANCELLED);
  expect(a.treeExists()).toBe(false);
  expect(m.hasBranch(STORY_BRANCH)).toBe(false);
  expect(w.remoteBranches()).not.toContain(STORY_BRANCH);
  expect(onGithub(RELEASE)).toBe(merged);
  expect(await w.callsOf("pr close")).toEqual([]);
  await poll();
  expect(items()).toEqual([]);
});

it("warns of the commits the other branch had once that is gone from GitHub, or can't be asked for", async () => {
  await mergedElsewhere();
  w.repo.git(dir(), "fetch", "-q", "origin");
  // The other branch has them, here as it was fetched and on GitHub.
  expect((await a.check()).unpushed).toEqual([]);
  const url = w.repo.git(dir(), "remote", "get-url", "origin").trim();
  w.repo.git(dir(), "remote", "set-url", "origin", `${url}-away`);
  expect((await a.check()).unpushed.some((line) => line.endsWith(" work"))).toBe(true);
  w.repo.git(dir(), "remote", "set-url", "origin", url);
  w.repo.git(w.remote, "branch", "-D", RELEASE);
  const warning = await a.check();
  expect(warning.unpushed.some((line) => line.endsWith(" work"))).toBe(true);
  // Confirmed with that warning, it goes all the same.
  await a.abandon(true, warning.token);
  expect(a.treeExists()).toBe(false);
});

it("still can't be abandoned once its PR was merged into its feature", async () => {
  await reviewed();
  mergeOutside(w.repo, w.remote);
  await w.gh.change((s) => void (s.prs[0]!.state = "MERGED"));
  await expect(a.check()).rejects.toThrow(ABANDON_MESSAGES.merged("STORY-1"));
});
