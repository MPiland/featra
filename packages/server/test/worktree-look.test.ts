/**
 * BUG-101: Featra's look at a story's folder before it removes it writes nothing in the worktree's registration. The
 * removal takes what was written there since it began for someone's new work, so a file git rewrote just before could
 * keep the folder. The real removal and real git; the registration is read as git's removal is about to run.
 */
import { readdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runGit } from "../src/git-run.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { cardRepo, type CardRepo } from "./card-repo.ts";
import { isRemoval } from "./held-folder.ts";

let repo: CardRepo;
let folder: string;
beforeEach(async () => {
  repo = await cardRepo();
  await writeFile(join(repo.main, "notes.txt"), "one\n");
  repo.commit(repo.main, "start");
  folder = repo.worktree("story", "story");
  // Another date than the index has: a git that may write brings the index up to date.
  const date = new Date("2026-01-02T03:04:05Z");
  await utimes(join(folder, "notes.txt"), date, date);
});
afterEach(() => repo.dispose());

/** Every file of the worktree's registration: what it has, and when it was written. */
async function registration() {
  const at = join(repo.main, ".git", "worktrees", "story");
  const files: Record<string, string> = {};
  for (const entry of await readdir(at, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    files[file] = `${(await stat(file, { bigint: true })).mtimeNs} ${await readFile(file, "hex")}`;
  }
  return files;
}

describe("Featra's look at a story's folder", () => {
  it("writes nothing in its registration before the removal", async () => {
    const before = await registration();
    expect(Object.keys(before)).toContain(join(repo.main, ".git", "worktrees", "story", "index"));
    let atRemoval: unknown = null;
    const run: typeof runGit = async (command, root, args, options) => {
      if (isRemoval(args)) atRemoval = await registration();
      return runGit(command, root, args, options);
    };
    const git = createMergeGit("git", run);
    await expect(git.removeStory(repo.main, folder, "none.md", "story", "main")).resolves.toEqual({
      remains: [],
      removed: true,
    });
    expect(atRemoval).toEqual(before);
  });

  it("still finds what isn't committed, and leaves it", async () => {
    await writeFile(join(folder, "notes.txt"), "two\n");
    await writeFile(join(folder, "new.txt"), "new\n");
    const before = await registration();
    await expect(createMergeGit().uncommitted(folder, "")).resolves.toEqual(["notes.txt", "new.txt"]);
    expect(await registration()).toEqual(before);
  });
});

const missing = async () => (await createMergeGit().changes(folder, "")).filter((c) => c.missing).map((c) => c.path);

describe("the files of its last commit that a folder doesn't have (BUG-118)", () => {
  it("are those deleted from it, staged changes or not, but none that commit doesn't have", async () => {
    await writeFile(join(folder, "more.txt"), "one\n");
    repo.commit(folder, "more");
    await writeFile(join(folder, "more.txt"), "two\n");
    await writeFile(join(folder, "new.txt"), "new\n");
    repo.git(folder, "add", "-A");
    for (const name of ["notes.txt", "more.txt", "new.txt"]) await rm(join(folder, name));
    expect(await missing()).toEqual(["more.txt", "notes.txt"]);
  });

  it("aren't those that a merge under way deleted", async () => {
    repo.git(repo.main, "rm", "-q", "notes.txt");
    repo.commit(repo.main, "gone");
    await writeFile(join(folder, "notes.txt"), "two\n");
    repo.commit(folder, "changed");
    expect(() => repo.git(folder, "merge", "-q", "main")).toThrow("git merge");
    expect(repo.git(folder, "status", "--porcelain")).toBe("UD notes.txt");
    expect(await missing()).toEqual([]);
  });
});
