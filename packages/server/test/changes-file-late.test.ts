/**
 * STORY-26: a file's lines are asked for when the project's last scan is behind, as right after a story's merge. The real
 * service on a real repository, its watch and its scans; only the system's file events never come.
 */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { appendHistory, FOLDER_CHANGES_MESSAGES, mergeCommitMessage, type ChatSummary } from "@featra/work-format";
import { createFolderChanges } from "../src/folder-changes.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { createScanner, type Scanner } from "../src/work-scan.ts";
import { createWorkWatches, type WorkWatches } from "../src/work-watch.ts";
import { card, type CardRepo } from "./card-repo.ts";
import { changesRepo, FEATURE, lines, STORY } from "./changes-repo.ts";
import { heldTimers } from "./held-timers.ts";
import { until } from "./until.ts";
import { silentWatch } from "./watch-spy.ts";

const scanner = createScanner(createRepoGit());
const story = card("STORY-1", "story", "FEAT-1", "In Progress", { branch: STORY });
let repo: CardRepo;
/** The story's folder, where its chat works. */
let tree: string;
let watches: WorkWatches;
let scans: number;

beforeEach(async () => {
  ({ repo, tree } = await changesRepo());
  await repo.write(repo.main, card("FEAT-1", "feature", null, "In Progress"));
  await repo.write(repo.main, story);
  await repo.write(repo.main, card("STORY-2", "story", "FEAT-1", "Ready"));
  repo.commit(repo.main, "plan");
  await writeFile(join(tree, "made.txt"), "one\n");
  repo.commit(tree, "work");
  scans = 0;
  const scan: Scanner["scan"] = (...args) => {
    scans += 1;
    return scanner.scan(...args);
  };
  watches = createWorkWatches({ ...scanner, scan }, () => {}, silentWatch);
});
afterEach(async () => {
  watches.close();
  await scanner.close();
  await repo.dispose();
});

/** Watches the project as it is now, as an open window does; what changes from then on is told to nobody. */
async function seen() {
  await watches.watch(repo.main, () => {});
  // The watchers it started ask for one more look (BUG-12).
  await until(() => scans === 2);
  await watches.shown(repo.main);
}

/** What goes while the project is scanned again for a file: the chat, or the whole project. */
type Goes = "chat" | "project";

/** The lines of made.txt in the chat of story `id`, which works in `cwd`; `goes` once the project is scanned again. */
async function made(id = "STORY-1", cwd = tree, goes?: Goes) {
  let gone: Goes | undefined;
  const fresh: WorkWatches["fresh"] = async (dir) => {
    const scan = await watches.fresh(dir);
    gone = goes;
    return scan;
  };
  const service = createFolderChanges({
    watches: { ...watches, fresh },
    chats: {
      dirOf: () => repo.main,
      list: () => (gone === "chat" ? [] : [{ id: "c", story: { id } }]) as unknown as ChatSummary[],
      info: () => ({ cwd }) as never,
    },
    timers: heldTimers().timers,
    isOpen: () => gone !== "project",
    log: () => {},
  });
  return lines(await service.file("c", "made.txt"));
}

it("shows a merged story's lines though the last scan saw its folder gone and not its merge yet", async () => {
  repo.git(repo.main, "worktree", "remove", "--force", tree);
  await seen();
  await repo.commitOn(
    FEATURE,
    async (t) => void repo.git(t, "merge", "-q", "--no-ff", "--no-commit", STORY),
    mergeCommitMessage(story),
  );
  const at = "2026-11-10T12:00:00Z";
  await repo.write(repo.main, appendHistory(story, { at, field: "merged", from: STORY, to: FEATURE, by: "system" }));
  repo.commit(repo.main, "merged");
  expect(await made()).toEqual([["+1 one"]]);
});

it("shows them when the story's folder was made again since the last scan", async () => {
  repo.git(repo.main, "worktree", "remove", "--force", tree);
  await seen();
  repo.git(repo.main, "worktree", "add", "-q", tree, STORY);
  expect(await made()).toEqual([["+1 one"]]);
});

it.each(["chat", "project"] as const)(
  "reads nothing more once the %s closed meanwhile, and says why it couldn't",
  async (goes) => {
    repo.git(repo.main, "worktree", "remove", "--force", tree);
    await seen();
    repo.git(repo.main, "worktree", "add", "-q", tree, STORY);
    // A chat without a story reads the project's own folder, which has a file of that name too.
    await writeFile(join(repo.main, "made.txt"), "of the project\n");
    await expect(made("STORY-1", tree, goes)).rejects.toThrow(FOLDER_CHANGES_MESSAGES.folderGone);
  },
);

it("says why there are no lines to read, and not that the file has no changes", async () => {
  await seen();
  await expect(made("STORY-2", repo.main)).rejects.toThrow(FOLDER_CHANGES_MESSAGES.noFolder);
  await expect(made("STORY-9")).rejects.toThrow(FOLDER_CHANGES_MESSAGES.noStory);
  repo.git(tree, "checkout", "-q", "-b", "other");
  await watches.fresh(repo.main);
  await expect(made()).rejects.toThrow(FOLDER_CHANGES_MESSAGES.offBranch);
  repo.git(repo.main, "worktree", "remove", "--force", tree);
  await expect(made()).rejects.toThrow(FOLDER_CHANGES_MESSAGES.folderGone);
});
