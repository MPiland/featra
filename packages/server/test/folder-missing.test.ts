/**
 * A branch whose worktree folder isn't there (BUG-102), as when the user deleted it or its drive is away: git keeps the
 * worktree on its list and the branch taken. Merge, Accept, Abandon, Hold, the Inbox and saving a card name the folder
 * and say what to do, and nothing forgets the worktree but the user. Real repositories, scanner, watches and git;
 * starting a story is in story-spawn-edge.test.ts, and what Featra does by itself in folder-missing-beside.test.ts.
 */
import { symlink } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createCardActions } from "../src/card-actions.ts";
import { createKnowledgeInbox } from "../src/knowledge-inbox.ts";
import { createStoryAcceptance } from "../src/story-acceptance.ts";
import { createStoryHold } from "../src/story-hold.ts";
import { missing as told, move } from "./missing-folder.ts";
import { abandonWorld, FEATURE_BRANCH, STORY_BRANCH } from "./story-abandon-world.ts";
import { storyCard } from "./story-prs-world.ts";

const a = abandonWorld();
const { m } = a;
const { w } = m;

const held = () => join(w.repo.root, "held");
const away = () => join(w.repo.root, "away");
const isListed = (folder: string) =>
  w.repo
    .git(w.repo.main, "worktree", "list", "--porcelain")
    .split(/\r?\n/)
    .includes(`worktree ${folder.replaceAll("\\", "/")}`);
const merge = () => m.merges.merge(w.repo.main, "STORY-1");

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

  it("isn't called missing, with a command that forgets it, when it only can't be read", async () => {
    await featureAway();
    await symlink(held(), held(), "junction");
    const err: unknown = await merge().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(String(err)).not.toContain("worktree remove");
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
  await a.start({ noGh: true });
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

  it("names it when the story is abandoned or held", async () => {
    await storyAway();
    await expect(a.check()).rejects.toMatchObject({ message: told(w.tree) });
    await expect(a.abandon(false, "")).rejects.toMatchObject({ message: told(w.tree) });
    const holds = createStoryHold({ scan: w.watches.scan, now: w.clock.now });
    await expect(holds.hold(w.repo.main, "STORY-1", true)).rejects.toMatchObject({ message: told(w.tree) });
    expect(m.hasBranch(STORY_BRANCH)).toBe(true);
  });

  it("names it when the Inbox acts on the story's knowledge", async () => {
    await storyAway();
    const inbox = createKnowledgeInbox({
      scan: w.watches.scan,
      observe: w.watches.observe,
      allowed: { dirs: () => [], has: () => false, onChange: () => () => {} },
      now: w.clock.now,
      log: () => {},
    });
    await expect(inbox.dismiss(w.repo.main, "STORY-1")).rejects.toMatchObject({ message: told(w.tree) });
    inbox.close();
  });

  it("names it when its card is saved while main's copy shows", async () => {
    await a.start({ noGh: true });
    const planned = storyCard("Ready", { id: "STORY-2", title: "More", branch: null });
    await w.repo.write(w.repo.main, planned);
    w.repo.commit(w.repo.main, "plan STORY-2");
    const tree = w.repo.worktree("featra/story-2-more", "story-2", FEATURE_BRANCH);
    await w.repo.write(tree, { ...planned, branch: "featra/story-2-more" });
    await w.settle();
    await move(tree, away());
    const cards = createCardActions({ scan: w.watches.scan, now: w.clock.now });
    const edit = { field: "title", from: "More", to: "Even more" } as const;
    expect(await cards.update(w.repo.main, "STORY-2", edit)).toMatchObject({
      ok: false,
      error: told(tree),
      view: { id: "STORY-2" },
    });
  });

  it("isn't called missing when it only can't be read", async () => {
    await storyAway();
    await symlink(w.tree, w.tree, "junction");
    const err: unknown = await merge().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(String(err)).not.toContain("worktree remove");
  });
});
