/**
 * BUG-90, end to end on the server: a story merged, abandoned or taken back after a failed start while something holds
 * its folder. The real merge, settle, abandon, start, scanner and card lane, real git and a real hold; GitHub is the
 * fake `gh` over a bare remote, and the chat manager and the clock are faked.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CANCELLED, isMerged, parseCard } from "@featra/work-format";
import type { StoryPrep } from "../src/chat-stories.ts";
import { REMOVE_NOTES } from "../src/merge-git.ts";
import { SETTLE_NOTES } from "../src/merge-settle.ts";
import { createStorySpawn, type Prepared } from "../src/story-spawn.ts";
import { card } from "./card-repo.ts";
import { CAN_HOLD, heldNote, holdFolder, releaseAll, releasedOnceRefused } from "./held-folder.ts";
import { abandonWorld, FEATURE_BRANCH, STORY_BRANCH } from "./story-abandon-world.ts";

const a = abandonWorld();
const { m } = a;
const { w } = m;
// Registered after the world's teardown, so it runs before the repository goes.
afterEach(releaseAll);

const merge = () => m.merges.merge(w.repo.main, "STORY-1");
const push = () => w.repo.git(w.tree, "push", "-q", "origin", STORY_BRANCH);
/** Neither the local nor the remote branch, nor a worktree git knows: at most the folder is left. */
function expectBranchesGone() {
  expect(m.hasBranch(STORY_BRANCH)).toBe(false);
  expect(w.remoteBranches()).not.toContain(STORY_BRANCH);
  expect(w.repo.git(w.repo.main, "worktree", "list").trim().split("\n")).toHaveLength(1);
}

describe("merging a story whose folder is held", () => {
  it("removes it all when the hold ends soon", { skip: !CAN_HOLD }, async () => {
    await a.start({ remote: true, noGh: true });
    await m.verified();
    push();
    m.gitRun = releasedOnceRefused(await holdFolder(w.tree)).run;
    await expect(merge()).resolves.toEqual({ remains: [] });
    expect(m.treeExists()).toBe(false);
    expectBranchesGone();
  });

  it("names only the folder when the hold lasts: the branches go", { skip: !CAN_HOLD }, async () => {
    await a.start({ remote: true, noGh: true });
    await m.verified();
    push();
    await holdFolder(w.tree);
    await expect(merge()).resolves.toEqual({ remains: [heldNote(w.tree)] });
    expect(m.treeExists()).toBe(true);
    expectBranchesGone();
    expect(isMerged(parseCard(w.repo.show(w.repo.main, FEATURE_BRANCH, "STORY-1")))).toBe(true);
  });

  it("through its PR, says that and the card's commit GitHub doesn't have", { skip: !CAN_HOLD }, async () => {
    await a.start();
    await m.verified();
    await holdFolder(w.tree);
    await expect(merge()).resolves.toEqual({ remains: [SETTLE_NOTES.ahead(FEATURE_BRANCH, 1), heldNote(w.tree)] });
    expectBranchesGone();
    // True with or without a hold: the merged card is a commit on the local branch that Featra doesn't push.
    const ahead = w.repo.git(w.repo.main, "log", "--format=%s", `origin/${FEATURE_BRANCH}..${FEATURE_BRANCH}`).trim();
    expect(ahead).toBe(`STORY-1: merged into ${FEATURE_BRANCH}`);
  });

  it("names the folder and both branches when git refuses before it deletes anything", async () => {
    await a.start({ remote: true, noGh: true });
    await m.verified();
    push();
    w.repo.git(w.repo.main, "worktree", "lock", w.tree);
    await expect(merge()).resolves.toEqual({
      remains: [REMOVE_NOTES.folder(w.tree), REMOVE_NOTES.branch(STORY_BRANCH), REMOVE_NOTES.remote(STORY_BRANCH)],
    });
    expect(await readFile(join(w.tree, "work.txt"), "utf8")).toBe("story\n");
    expect(m.hasBranch(STORY_BRANCH)).toBe(true);
    expect(w.remoteBranches()).toContain(STORY_BRANCH);
  });
});

describe("abandoning a story whose folder is held", () => {
  it.each([
    ["kept as Cancelled", true],
    ["discarded", false],
  ])("names only the folder when the hold lasts, %s", { skip: !CAN_HOLD }, async (_, keep) => {
    await a.start({ remote: true, noGh: true });
    await a.commitInTree("work.txt", "Work");
    push();
    const { token } = await a.check();
    await holdFolder(w.tree);
    await expect(a.abandon(keep, token)).resolves.toMatchObject({ remains: [heldNote(w.tree)] });
    expectBranchesGone();
    expect(a.cardOn(FEATURE_BRANCH)?.status).toBe(keep ? CANCELLED : undefined);
  });

  it("names the folder and both branches when git refuses before it deletes anything", async () => {
    await a.start({ remote: true, noGh: true });
    await a.commitInTree("work.txt", "Work");
    push();
    await a.scratch("draft.txt");
    w.repo.git(w.repo.main, "worktree", "lock", w.tree);
    const { remains } = await a.abandon(true, (await a.check()).token);
    expect(remains).toEqual([
      REMOVE_NOTES.folder(w.tree),
      REMOVE_NOTES.branch(STORY_BRANCH),
      REMOVE_NOTES.remote(STORY_BRANCH),
    ]);
    expect(await readFile(join(w.tree, "draft.txt"), "utf8")).toBe("unsaved\n");
    expect(m.hasBranch(STORY_BRANCH)).toBe(true);
    expect(w.remoteBranches()).toContain(STORY_BRANCH);
  });
});

/** Starts STORY-2 through the real story start, in a folder inside the repository as Featra does; what it prepared. */
async function startStory2(): Promise<Prepared> {
  let made: Prepared | undefined;
  const prep = {
    chat: "story-chat",
    role: { id: "developer", provider: "claude" },
    settings: { model: "test-model", effort: "medium" },
    spot: { folder: (top: string, name: string) => join(top, ".claude", "worktrees", name), ignore: ".claude/" },
  } as unknown as StoryPrep;
  const spawns = createStorySpawn({
    scan: w.watches.scan,
    now: w.clock.now,
    chats: {
      queuedStory: () => false,
      startStory: async (opts) => {
        made = (await opts.prepare(prep)) as Prepared;
        return { chat: "story-chat", queued: false };
      },
    },
  });
  await spawns.start(w.repo.main, "STORY-2");
  return made!;
}

describe("a story whose start is taken back while its folder is held", () => {
  it("says the folder stays, and starts again in it, held or not", { skip: !CAN_HOLD }, async () => {
    await a.start({ remote: false });
    await w.repo.write(w.repo.main, card("STORY-2", "story", "FEAT-1", "Ready"));
    await w.settle();
    const first = await startStory2();
    const release = await holdFolder(first.cwd);
    await expect(first.undo()).resolves.toEqual([heldNote(first.cwd)]);
    expect(w.repo.git(w.repo.main, "branch", "--list", "featra/story-2*").trim()).toBe("");

    const again = await startStory2();
    expect(again.cwd).toBe(first.cwd);
    expect(w.repo.git(again.cwd, "rev-parse", "--abbrev-ref", "HEAD").trim()).toMatch(/^featra\/story-2/);
    expect(existsSync(join(again.cwd, ".featra", "cards", "STORY-2-card.md"))).toBe(true);
    await release();
    await expect(again.undo()).resolves.toEqual([]);
    expect(existsSync(again.cwd)).toBe(false);
    await expect(startStory2()).resolves.toMatchObject({ cwd: first.cwd });
  });
});
