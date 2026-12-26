/**
 * The Inbox items of stories merged on GitHub outside Featra (BUG-94, BUG-100): one for each story, kept in the
 * repository's git directory, until it is dismissed or nothing it says is still so. Real PR poller, merge, settle,
 * scanner, store and git; GitHub, the chats and the clock are faked. As the window sees them: outside-merges-inbox.test.ts.
 */
import { existsSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isMerged, MERGE_MESSAGES, OUTSIDE_COPY, parseCard } from "@featra/work-format";
import { REMOVE_NOTES } from "../src/merge-git.ts";
import { createOutsideMerges } from "../src/outside-merges.ts";
import { MINUTE } from "./manual-clock.ts";
import { mergeOutside } from "./merge-outside.ts";
import { FEATURE_BRANCH, mergeWorld, SESSION, STORY_BRANCH } from "./story-merge-world.ts";
import { rebase, UNFINISHED } from "./unfinished-states.ts";
import { until } from "./until.ts";

const m = mergeWorld();
const { w } = m;
const file = () => join(w.repo.main, ".git", "featra", "outside-merges.json");
const items = () => m.outside.watch(() => {}).items;
const scan = async () => (await w.watches.scan(w.repo.main))!;
const card = { id: "STORY-1", title: "Open a PR" };

/** The user looks at the window again; resolves once the folders have been looked at. */
async function focus() {
  m.outside.focus();
  await m.outside.idle();
}

/** Moves the clock past a read of the PRs and lets what it started finish. */
async function poll() {
  w.clock.advance(2 * MINUTE);
  await w.settle();
  await w.settle();
}

/** STORY-1's PR, read as open here, is merged on GitHub after `before` left something in its folder. */
async function mergedAfter(before: () => unknown) {
  await m.start();
  await m.verified();
  await poll();
  await before();
  mergeOutside(w.repo, w.remote);
  await w.gh.change((s) => {
    s.prs[0]!.state = "MERGED";
  });
  await poll();
}
/** STORY-1's card is committed and pushed, and a rebase begun in its folder. */
function begun() {
  w.repo.git(w.tree, "add", "-A");
  w.repo.git(w.tree, "commit", "-q", "-m", "its card");
  w.repo.git(w.tree, "push", "-q", "origin", STORY_BRANCH);
  rebase(m);
}
const draft = () => writeFile(join(w.tree, "draft.txt"), "unsaved\n");

describe("what stayed after a merge outside Featra (BUG-94)", () => {
  it("says nothing when everything was removed", async () => {
    await mergedAfter(() => {});
    expect(m.treeExists()).toBe(false);
    expect(items()).toEqual([]);
    expect(existsSync(file())).toBe(false);
  });

  it("leaves out what no longer stays, and goes with the last of it", async () => {
    await mergedAfter(draft);
    const [kept, ...branches] = items()[0]!.notes;
    expect(kept).toBe(REMOVE_NOTES.kept(w.tree));
    expect(branches).toEqual([REMOVE_NOTES.branch(STORY_BRANCH), REMOVE_NOTES.remote(STORY_BRANCH)]);
    await focus();
    expect(items()[0]!.notes).toEqual([kept, ...branches]);

    await rm(w.tree, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    await focus();
    expect(items()[0]!.notes).toEqual(branches);
    w.repo.git(w.repo.main, "worktree", "prune");
    w.repo.git(w.repo.main, "branch", "-D", STORY_BRANCH);
    await until(() => items()[0]?.notes.length === 1);
    expect(items()[0]!.notes).toEqual([REMOVE_NOTES.remote(STORY_BRANCH)]);
    await m.outside.dismiss(w.repo.main, "STORY-1");
    expect(items()).toEqual([]);
    expect(JSON.parse(await readFile(file(), "utf8"))).toEqual([]);
  });

  it("keeps one item for each story, changed in place", async () => {
    await m.start();
    const left = { folder: w.tree, branch: STORY_BRANCH };
    await m.outside.set(w.repo.main, await scan(), card, { ...left, notes: ["One."] });
    const since = items()[0]!.since;
    w.clock.advance(MINUTE);
    await m.outside.set(w.repo.main, await scan(), card, { ...left, notes: ["Two."] });
    expect(items()).toEqual([{ project: w.repo.main, story: "STORY-1", title: card.title, since, notes: ["Two."] }]);
    await m.outside.set(w.repo.main, await scan(), card, { ...left, notes: [] });
    expect(items()).toEqual([]);
  });

  it("stays while the drive the folder is on is away", async () => {
    await m.start();
    const folder = join(w.repo.root, "drive", "story-1");
    const left = { folder, branch: "gone", notes: [REMOVE_NOTES.kept(folder)] };
    await m.outside.set(w.repo.main, await scan(), card, left);
    await focus();
    expect(items()).toHaveLength(1);
    await mkdir(join(w.repo.root, "drive"));
    await focus();
    expect(items()).toEqual([]);
  });

  it.each([
    ["isn't JSON", "{"],
    ["isn't a list", "{}"],
  ])("has no items, and logs it, when their file %s", async (_, text) => {
    await m.start();
    await m.outside.idle();
    await mkdir(join(w.repo.main, ".git", "featra"), { recursive: true });
    await writeFile(file(), text);
    const logs: string[] = [];
    const again = createOutsideMerges({
      observe: w.watches.observe,
      allowed: { dirs: () => [w.repo.main], has: () => true, onChange: () => () => {} },
      now: w.clock.now,
      log: (line) => logs.push(line),
    });
    await again.idle();
    expect(again.watch(() => {}).items).toEqual([]);
    expect(logs).toEqual([expect.stringContaining("What merges on GitHub left couldn't be read")]);
    await again.set(w.repo.main, await scan(), card, { folder: w.tree, branch: STORY_BRANCH, notes: ["One."] });
    expect(again.watch(() => {}).items).toHaveLength(1);
    again.close();
  });
});

describe("a story merged on GitHub in the middle of a rebase (BUG-100)", () => {
  it("keeps its folder and session, and says it once, also when dismissed", async () => {
    await mergedAfter(begun);
    const waiting = [UNFINISHED, OUTSIDE_COPY.notYet];
    expect(items().map((i) => i.notes)).toEqual([waiting]);
    await poll();
    expect(items().map((i) => i.notes)).toEqual([waiting]);
    await m.outside.dismiss(w.repo.main, "STORY-1");
    expect(items()).toEqual([]);
    await poll();
    await focus();
    expect(items()).toEqual([]);
    expect(m.treeExists()).toBe(true);
    expect(m.retired).toEqual([]);

    // What stayed once it settled is news.
    w.repo.git(w.tree, "rebase", "--abort");
    await draft();
    await until(async () => (await scan()).resolution.cards.some((c) => c.owner.kind === "worktree"));
    await poll();
    expect(m.retired).toEqual([SESSION]);
    expect(isMerged(parseCard(w.repo.show(w.repo.main, FEATURE_BRANCH, "STORY-1")))).toBe(true);
    expect(items()[0]!.notes[0]).toBe(REMOVE_NOTES.kept(w.tree));
  });

  it("still refuses the user's Merge at once, saying why", async () => {
    await mergedAfter(begun);
    await expect(m.merges.merge(w.repo.main, "STORY-1")).rejects.toThrow(MERGE_MESSAGES.unfinished("STORY-1"));
  });
});
