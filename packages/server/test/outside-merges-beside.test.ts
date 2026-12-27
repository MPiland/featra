/**
 * What the Inbox says of a merge on GitHub (BUG-94, BUG-100) when something goes on beside it: Merge or Abandon in Featra,
 * a file that can't be read or saved, a restart, or the project closing. Real PR poller, merge, abandon, settle, scanner,
 * store and git; GitHub, the chats and the clock are faked.
 */
import { mkdir, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isMerged, OUTSIDE_COPY, parseCard } from "@featra/work-format";
import type { AllowedProjects } from "../src/allowed-projects.ts";
import { SETTLE_NOTES } from "../src/merge-settle.ts";
import { createOutsideMerges, waitingNotes } from "../src/outside-merges.ts";
import { cardPath } from "./card-repo.ts";
import { MINUTE } from "./manual-clock.ts";
import { mergeOutside } from "./merge-outside.ts";
import { abandonWorld, FEATURE_BRANCH, PR, STORY_BRANCH } from "./story-abandon-world.ts";
import { rebase, UNFINISHED } from "./unfinished-states.ts";

const a = abandonWorld();
const { m } = a;
const { w } = m;
const featra = () => join(w.repo.main, ".git", "featra");
const file = () => join(featra(), "outside-merges.json");
const saved = async () => JSON.parse(await readFile(file(), "utf8")) as { story: string }[];
const shown = (outside = m.outside) => outside.watch(() => {}).items;
const onFeature = () => parseCard(w.repo.show(w.repo.main, FEATURE_BRANCH, "STORY-1"));
const card = (id = "STORY-1") => ({ id, title: "Open a PR" });
const left = (notes: string[]) => ({ folder: w.tree, branch: STORY_BRANCH, notes });
const set = async (id: string, what: Parameters<typeof m.outside.set>[3], outside = m.outside) =>
  outside.set(w.repo.main, (await w.watches.scan(w.repo.main))!, card(id), what);

/** Featra started again on the same repository. */
const again = (allowed: Pick<AllowedProjects, "dirs" | "has" | "onChange"> = w.allowed) =>
  createOutsideMerges({ observe: w.watches.observe, allowed, now: w.clock.now, log: (line) => m.logs.push(line) });

async function focus(outside = m.outside) {
  outside.focus();
  await outside.idle();
}
async function poll() {
  w.clock.advance(2 * MINUTE);
  await w.settle();
  await w.settle();
}
const waiting = () => shown().map((i) => i.notes);
/** A folder where the file or its next text goes: it can't be read, or written. */
const block = (path: string) => mkdir(path, { recursive: true });

/** STORY-1's PR, read as open. */
async function reviewed() {
  await a.start();
  await m.verified();
  await poll();
}
const mergedOnGithub = async () => {
  mergeOutside(w.repo, w.remote);
  await w.gh.change((s) => void (s.prs[0]!.state = "MERGED"));
};
/** STORY-1's card is committed and pushed, and a rebase begun in its folder. */
function begun() {
  w.repo.git(w.tree, "add", "-A");
  w.repo.git(w.tree, "commit", "-q", "-m", "its card");
  w.repo.git(w.tree, "push", "-q", "origin", STORY_BRANCH);
  rebase(m);
}

describe("a merge made in Featra while GitHub is being read", () => {
  it("isn't settled again, nor said to be made on GitHub", async () => {
    await reviewed();
    // Work of its own in the folder, which stays, so the story's worktree still has the card after the merge.
    const nested = join(w.tree, "nested");
    await mkdir(nested);
    w.repo.git(nested, "init", "-q");
    await writeFile(join(nested, "a.txt"), "mine\n");
    await writeFile(join(w.repo.main, ".git", "info", "exclude"), "nested/\n");
    // A read of the PRs has scanned the project, and waits while Featra merges the story.
    let go!: () => void;
    let reach!: () => void;
    const gate = new Promise<void>((resolve) => (go = resolve));
    const reached = new Promise<void>((resolve) => (reach = resolve));
    const real = w.settings.github;
    w.settings.github = async (dir) => {
      w.settings.github = real;
      reach();
      await gate;
      return real(dir);
    };
    w.clock.advance(2 * MINUTE);
    await reached;
    await m.merges.merge(w.repo.main, "STORY-1");
    expect(isMerged(onFeature())).toBe(true);
    expect(m.treeExists()).toBe(true);
    const tip = m.tip(FEATURE_BRANCH);
    go();
    await w.settle();
    await w.settle();
    await m.outside.idle();
    expect(shown()).toEqual([]);
    expect(m.tip(FEATURE_BRANCH)).toBe(tip);
    expect(m.logs).toEqual([]);
  });

  it("is settled by a later read when the feature branch couldn't take the card", async () => {
    await reviewed();
    // The feature branch is checked out, with a change to the card in the way.
    w.repo.git(w.repo.main, "checkout", "-q", FEATURE_BRANCH);
    const path = join(w.repo.main, ...cardPath("STORY-1").split("/"));
    const before = await readFile(path, "utf8");
    await writeFile(path, `${before}\nA local change.\n`);
    await expect(m.merges.merge(w.repo.main, "STORY-1")).resolves.toEqual({
      remains: [SETTLE_NOTES.feature(FEATURE_BRANCH)],
    });
    await poll();
    expect(m.treeExists()).toBe(true);
    await writeFile(path, before);
    await poll();
    expect(isMerged(onFeature())).toBe(true);
    expect(m.treeExists()).toBe(false);
  });

  it("leaves a story to the merge that is still running", async () => {
    await reviewed();
    const { reached, release } = m.hold();
    const merge = m.merges.merge(w.repo.main, "STORY-1");
    await reached;
    await m.merges.merged(w.repo.main, "STORY-1", { url: PR, head: m.tip(STORY_BRANCH), base: FEATURE_BRANCH });
    expect(m.logs).toEqual([]);
    release();
    await merge;
    expect(shown()).toEqual([]);
  });
});

describe("a file of items that can't be read or saved", () => {
  it("refuses Dismiss when it can't be saved, and keeps the item", async () => {
    await m.start();
    await set("STORY-1", left(["One."]));
    await block(`${file()}.tmp`);
    await expect(m.outside.dismiss(w.repo.main, "STORY-1")).rejects.toThrow("Couldn't dismiss this. Try again.");
    expect(shown()).toHaveLength(1);
    expect(await saved()).toHaveLength(1);
    await rmdir(`${file()}.tmp`);
    await m.outside.dismiss(w.repo.main, "STORY-1");
    expect(shown()).toEqual([]);
    expect(await saved()).toEqual([]);
  });

  it("shows what couldn't be added to it, and adds that once it can be read", async () => {
    await m.start();
    await m.outside.idle();
    await set("STORY-2", left(["Two."]));
    const text = await readFile(file(), "utf8");
    await rm(file());
    await block(file());
    const outside = again();
    await outside.idle();
    await set("STORY-1", left(["One."]), outside);
    expect(shown(outside).map((i) => i.story)).toEqual(["STORY-1"]);
    await expect(outside.dismiss(w.repo.main, "STORY-1")).rejects.toThrow("Couldn't dismiss this. Try again.");
    expect(shown(outside)).toHaveLength(1);
    await rmdir(file());
    await writeFile(file(), text);
    await focus(outside);
    expect(shown(outside).map((i) => i.story)).toEqual(["STORY-1", "STORY-2"]);
    expect((await saved()).map((i) => i.story).toSorted()).toEqual(["STORY-1", "STORY-2"]);
    outside.close();
  });

  it("saves later what couldn't be saved", async () => {
    await m.start();
    await m.outside.idle();
    await block(`${file()}.tmp`);
    await set("STORY-1", left(["One."]));
    expect(shown()).toHaveLength(1);
    expect(m.logs).toEqual([expect.stringContaining("couldn't be read or saved")]);
    await rmdir(`${file()}.tmp`);
    await focus();
    expect(await saved()).toHaveLength(1);
  });
});

describe("a story that waits in the middle of a rebase", () => {
  it("isn't said to be merged while its PR is open", async () => {
    await reviewed();
    begun();
    await poll();
    expect(shown()).toEqual([]);
    await mergedOnGithub();
    await poll();
    expect(waiting()).toEqual([[UNFINISHED, OUTSIDE_COPY.notYet]]);
  });

  it("no longer waits once it is abandoned, though git keeps its folder", async () => {
    await reviewed();
    begun();
    await mergedOnGithub();
    await poll();
    expect(waiting()).toEqual([[UNFINISHED, OUTSIDE_COPY.notYet]]);
    w.repo.git(w.repo.main, "worktree", "lock", w.tree);
    await a.abandon(true, (await a.check()).token);
    expect(m.treeExists()).toBe(true);
    expect(shown()).toEqual([]);
    await poll();
    await m.outside.idle();
    expect(shown()).toEqual([]);
  });

  it("isn't looked for on GitHub once it is abandoned, though git keeps its folder", async () => {
    await reviewed();
    begun();
    await poll();
    w.repo.git(w.repo.main, "worktree", "lock", w.tree);
    await a.abandon(true, (await a.check()).token);
    await w.settle();
    const reads = (await w.callsOf("pr view")).length;
    expect(reads).toBeGreaterThan(0);
    await poll();
    expect(await w.callsOf("pr view")).toHaveLength(reads);
  });

  it("no longer waits once its folder is gone", async () => {
    await m.start();
    const folder = join(w.repo.root, "gone");
    await set("STORY-1", { folder, branch: STORY_BRANCH, notes: waitingNotes(UNFINISHED), waits: true });
    await focus();
    expect(shown()).toEqual([]);
  });

  it("still waits after a restart, dismissed or not", async () => {
    await m.start();
    await m.verified();
    begun();
    const waits = { ...left(waitingNotes(UNFINISHED)), waits: true as const };
    await set("STORY-1", waits);
    const second = again();
    await second.idle();
    expect(shown(second)).toHaveLength(1);
    await second.dismiss(w.repo.main, "STORY-1");
    second.close();
    const third = again();
    await third.idle();
    await set("STORY-1", waits, third);
    expect(shown(third)).toEqual([]);
    third.close();
    // The first still shows its own; once the rebase is over, what is read from the file goes too.
    await set("STORY-1", { ...left([]) });
    await set("STORY-1", waits);
    const fourth = again();
    await fourth.idle();
    expect(shown(fourth)).toHaveLength(1);
    w.repo.git(w.tree, "rebase", "--abort");
    await focus(fourth);
    expect(shown(fourth)).toEqual([]);
    fourth.close();
  });
});

it("shows what stayed of a story whose wait was dismissed", async () => {
  await m.start();
  await set("STORY-1", { ...left(waitingNotes(UNFINISHED)), waits: true });
  await m.outside.dismiss(w.repo.main, "STORY-1");
  expect(shown()).toEqual([]);
  await set("STORY-1", left(["One."]));
  expect(waiting()).toEqual([["One."]]);
});

it("keeps the items of two stories that settle at once", async () => {
  await m.start();
  await Promise.all([set("STORY-1", left(["One."])), set("STORY-2", left(["Two."]))]);
  expect(shown()).toHaveLength(2);
  expect(await saved()).toHaveLength(2);
});

it("leaves out the items of a project that is closed", async () => {
  await m.start();
  const outside = again();
  await outside.idle();
  await set("STORY-1", left(["One."]), outside);
  const told: number[] = [];
  outside.watch((items) => void told.push(items.length));
  w.allowed.set([]);
  expect(shown(outside)).toEqual([]);
  expect(told).toEqual([0]);
  outside.close();
});
