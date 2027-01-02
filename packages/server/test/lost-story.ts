/**
 * A story in its own worktree whose folder is deleted, or only the files in it (BUG-157): what the tests on ending a
 * feature share. Each way is tried on a branch named after the story, as Featra names them, and on one that isn't.
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { Card } from "@featra/work-format";
import { filesMissing, folderMissing } from "../src/folder-missing.ts";
import { card, cardPath, type CardRepo } from "./card-repo.ts";

export const ID = "STORY-2";
const ways = ["folder", "files"] as const;
const branches = ["story/2-more", "work/x"];
/** Every way to lose the story, as `it.each` takes them. */
export const LOST = ways.flatMap((way) => branches.map((branch) => [way, branch] as const));
export type Way = (typeof ways)[number];

/** STORY-2 at `status` in a worktree of its own on `branch`, made from `from`; how to lose it, and what is said then. */
export async function ownTree(repo: CardRepo, from: string, branch: string, status: string, extra: Partial<Card> = {}) {
  const tree = repo.worktree(branch, "own", from);
  await repo.write(tree, card(ID, "story", "FEAT-1", status, { title: "More", branch, ...extra }));
  repo.commit(tree, `${ID} ${status}`);
  return {
    tree,
    lose: (way: Way) => rm(way === "folder" ? tree : join(tree, ".featra"), { recursive: true, force: true }),
    /** Why the feature waits for it. */
    why: (way: Way) =>
      `${ID} can't be read. ${way === "folder" ? folderMissing(tree, repo.main) : filesMissing(tree, cardPath(ID)).message}`,
  };
}
