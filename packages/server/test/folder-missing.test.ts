/**
 * A branch whose worktree folder isn't there (BUG-102), as when the user deleted it or its drive is away: git keeps the
 * worktree on its list and the branch taken. Merge, Accept and saving a card name the folder and say what to do, and
 * nothing forgets the worktree but the user. Real repositories, scanner, watches and git; starting a story is in
 * story-spawn-edge.test.ts.
 */
import { cp, rm } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createCardActions } from "../src/card-actions.ts";
import { createStoryAcceptance } from "../src/story-acceptance.ts";
import { FEATURE_BRANCH, mergeWorld, STORY_BRANCH } from "./story-merge-world.ts";

const m = mergeWorld();
const { w } = m;

const told = (folder: string) =>
  `The folder ${folder} is missing. Bring it back, or run: git worktree remove "${folder}"`;
const held = () => join(w.repo.root, "held");
const away = () => join(w.repo.root, "away");
const isListed = (folder: string) =>
  w.repo
    .git(w.repo.main, "worktree", "list", "--porcelain")
    .split(/\r?\n/)
    .includes(`worktree ${folder.replaceAll("\\", "/")}`);
const merge = () => m.merges.merge(w.repo.main, "STORY-1");

/** Moves a folder, as a copy: Windows doesn't rename one the watches look into. */
async function move(from: string, to: string) {
  await cp(from, to, { recursive: true });
  await rm(from, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}

/** STORY-1, Verified, with its feature's branch in a worktree whose folder is away. */
async function featureAway() {
  await m.start({ noGh: true });
  await m.verified();
  w.repo.git(w.repo.main, "worktree", "add", "-q", held(), FEATURE_BRANCH);
  await w.settle();
  await move(held(), away());
}

describe("the feature branch's folder is away", () => {
  it("names it when a story merges, and the story merges once it is back", async () => {
    await featureAway();
    await expect(merge()).rejects.toMatchObject({ message: told(held()) });
    expect(isListed(held())).toBe(true);
    await move(away(), held());
    await expect(merge()).resolves.toEqual({ remains: [] });
  });

  it("names a command that lets the story merge", async () => {
    await featureAway();
    await expect(merge()).rejects.toMatchObject({ message: told(held()) });
    w.repo.git(w.repo.main, "worktree", "remove", held());
    await expect(merge()).resolves.toEqual({ remains: [] });
  });
});

it("is named in what a merge on GitHub leaves to do, with the PR merged", async () => {
  await m.start();
  await m.verified();
  w.repo.git(w.repo.main, "worktree", "add", "-q", held(), FEATURE_BRANCH);
  await w.settle();
  await move(held(), away());
  await expect(merge()).resolves.toMatchObject({ remains: expect.arrayContaining([told(held())]) });
  expect((await w.gh.load()).prs[0]?.state).toBe("MERGED");
});

/** STORY-1, Verified, with its own folder away. */
async function storyAway() {
  await m.start({ noGh: true });
  await m.verified("Acceptance");
  await move(w.tree, away());
}

describe("the story's own folder is away", () => {
  it("names it when the story merges, and the story merges once it is back", async () => {
    await storyAway();
    await expect(merge()).rejects.toMatchObject({ message: told(w.tree) });
    expect(isListed(w.tree)).toBe(true);
    expect(m.hasBranch(STORY_BRANCH)).toBe(true);
    await move(away(), w.tree);
    await expect(merge()).resolves.toEqual({ remains: [] });
  });

  it("names it when the story is accepted or its card is saved", async () => {
    await storyAway();
    const deps = { scan: w.watches.scan, now: w.clock.now };
    const accepts = createStoryAcceptance({ ...deps, chats: m.chats });
    await expect(accepts.accept(w.repo.main, "STORY-1")).rejects.toMatchObject({ message: told(w.tree) });
    const edit = { field: "title", from: "Open a PR", to: "Open the PR" } as const;
    expect(await createCardActions(deps).update(w.repo.main, "STORY-1", edit)).toMatchObject({
      ok: false,
      error: told(w.tree),
    });
  });
});
