/**
 * What Featra does with a card whose worktree has lost its files (BUG-157): it goes by the owner's copy, so it takes no
 * older one for it, and what is refused says what is wrong with the folder. Real scanner, git, start and copies; only
 * the chat manager, whose start of an agent is what the test looks for, is faked.
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { cardViewIn } from "../src/card-actions.ts";
import { createCopyActions } from "../src/copy-actions.ts";
import { filesMissing, folderMissing } from "../src/folder-missing.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createStorySpawn } from "../src/story-spawn.ts";
import { card, cardPath } from "./card-repo.ts";
import { lostWorktree, shown } from "./lost-worktree.ts";
import { errorOf } from "./story-stop-world.ts";

const w = lostWorktree();
/** A branch whose name doesn't say which story it is of: only the story's card does. */
const ODD = "try-it";
let tree: string;
let started: string[];
const now = () => new Date(0);

const startStory = async ({ story }: { story: { id: string } }) => {
  started.push(story.id);
  return { chat: "chat-1", queued: false };
};
const start = () => {
  const chats = { startStory, queuedStory: () => null } as never;
  return errorOf(createStorySpawn({ scan: w.scanner.scan, now, chats }).start(w.repo.main, "STORY-1"));
};

beforeEach(async () => {
  started = [];
  tree = w.repo.worktree(ODD, "odd");
  await w.repo.write(tree, card("STORY-1", "story", "FEAT-1", "In Progress", { title: "Begun", branch: ODD }));
  w.repo.commit(tree, "begin");
});

const loseFiles = () => rm(join(tree, ".featra"), { recursive: true, force: true });
const loseFolder = () => rm(tree, { recursive: true, force: true });
const wordsOf = {
  folder: () => folderMissing(tree, w.repo.main),
  files: () => filesMissing(tree, cardPath("STORY-1")).message,
};

describe("a story whose worktree is on a branch that isn't named after it", () => {
  it.each([
    ["its folder is missing", loseFolder, wordsOf.folder],
    ["its folder has lost its files", loseFiles, wordsOf.files],
  ])("isn't started again from the plan's copy while %s, and that is said", async (_how, lose, words) => {
    await lose();
    expect(await start()).toBe(words());
    expect(started).toEqual([]);
    const view = cardViewIn(await w.scanner.scan(w.repo.main), "STORY-1");
    expect(view).toMatchObject({ title: "Begun", status: "In Progress", unread: true, readOnly: words() });
  });

  it("is gone when its card alone was deleted there, and the plan's copy doesn't bring it back", async () => {
    await rm(w.repo.file(tree, "STORY-1"));
    expect(shown((await w.scanner.scan(w.repo.main))?.list)).toEqual(["On its branch: "]);
    expect(await start()).not.toBeNull();
    expect(started).toEqual([]);
  });
});

describe("an edit made in a copy of a card whose worktree has lost its files", () => {
  it.each([
    ["the folder is missing", w.loseFolder],
    ["only its files are gone", w.loseFiles],
  ])("isn't applied while %s, and the answer says why", async (_how, lose) => {
    await w.repo.write(w.repo.main, card("FEAT-1", "feature", null, "approved", { title: "Edited in main" }));
    await lose();
    const actions = createCopyActions({ git: createRepoGit(), scan: w.scanner.scan, now });
    expect(await actions.apply(w.repo.main, `main|${cardPath("FEAT-1")}`)).toEqual({
      ok: false,
      error: "The owner's copy can't be read. Fix it first.",
    });
  });
});
