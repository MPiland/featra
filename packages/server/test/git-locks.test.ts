/**
 * BUG-34: each git Featra runs that writes the index or a ref waits while another git holds the lock it needs, then
 * succeeds; one that never lets go is said in one short line, not as local changes in the way. Real git in a temporary
 * repository and real lock files; the git run lets the lock go once Featra's first try has failed on it, as the other
 * git would.
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAbandonGit } from "../src/abandon-git.ts";
import { GIT_BUSY, runGit } from "../src/git-run.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { moveRefs } from "../src/own-commits.ts";
import { createRepoGit } from "../src/repo-git.ts";
import { cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";

let repo: CardRepo;
const git = (cwd: string, ...args: string[]) => repo.git(cwd, ...args);
let held: string[] = [];

beforeEach(async () => {
  repo = await cardRepo();
  withIdentity(repo);
  await writeFile(join(repo.main, "notes.txt"), "one\n");
  repo.commit(repo.main, "start");
  held = [];
});
afterEach(async () => {
  await Promise.all(held.map((lock) => rm(lock, { force: true })));
  await repo.dispose();
});

/** Another git's lock on `name` in the shared git folder (`index`, `refs/heads/topic`); its file. */
async function hold(name: string): Promise<string> {
  const lock = join(git(repo.main, "rev-parse", "--path-format=absolute", "--git-common-dir"), `${name}.lock`);
  await mkdir(dirname(lock), { recursive: true });
  await writeFile(lock, "");
  held.push(lock);
  return lock;
}

/** The platform's git, which lets `lock` go once Featra's first run of `command` has failed; its runs of it. */
function letGoAfterFirst(lock: string, command: string) {
  const tried: string[][] = [];
  const run: typeof runGit = async (cmd, dir, args, options) => {
    const r = await runGit(cmd, dir, args, options);
    if (args.includes(command) && tried.push(args) === 1) await rm(lock, { force: true });
    return r;
  };
  return { run, tried };
}

/** A new commit on `from`, on no branch. */
const childOf = (from: string) => git(repo.main, "commit-tree", "-p", from, "-m", "next", `${from}^{tree}`);

describe("publishing a commit onto a branch (merge-git.ts)", () => {
  it("fast-forwards the checkout that has the branch once another git lets go of its index", async () => {
    const old = git(repo.main, "rev-parse", "main");
    const commit = childOf(old);
    const { run, tried } = letGoAfterFirst(await hold("index"), "merge");
    expect(await createMergeGit("git", run).publish(repo.main, "main", commit, old)).toBe(true);
    expect(tried).toHaveLength(2);
    expect(git(repo.main, "rev-parse", "main")).toBe(commit);
  });

  it("moves a branch nobody has checked out once another git lets go of its ref", async () => {
    git(repo.main, "branch", "topic");
    const old = git(repo.main, "rev-parse", "topic");
    const commit = childOf(old);
    const { run, tried } = letGoAfterFirst(await hold("refs/heads/topic"), "update-ref");
    expect(await createMergeGit("git", run).publish(repo.main, "topic", commit, old)).toBe(true);
    expect(tried).toHaveLength(2);
    expect(git(repo.main, "rev-parse", "topic")).toBe(commit);
  });

  it("says git is busy, not that local changes are in the way, when the lock is never let go", async () => {
    const old = git(repo.main, "rev-parse", "main");
    await hold("index");
    const failure = await createMergeGit()
      .publish(repo.main, "main", childOf(old), old)
      .then(
        () => null,
        (e: Error) => e,
      );
    expect(failure).toBeInstanceOf(Error);
    expect(failure?.message).toBe(GIT_BUSY);
    expect(git(repo.main, "rev-parse", "main")).toBe(old);
  });
});

describe("taking a story's branch away", () => {
  it("deletes a merged story's branch after its worktree once another git lets go of the branch (merge-git.ts)", async () => {
    const folder = repo.worktree("story", "story");
    const { run, tried } = letGoAfterFirst(await hold("refs/heads/story"), "branch");
    const removed = await createMergeGit("git", run).removeStory(repo.main, folder, "none.md", "story", "main");
    expect(removed).toEqual({ remains: [], removed: true });
    expect(tried).toHaveLength(2);
    expect(git(repo.main, "branch", "--list", "story")).toBe("");
  });

  it("deletes an abandoned story's branch at its commit once another git lets go of it (abandon-git.ts)", async () => {
    git(repo.main, "branch", "topic");
    const tip = git(repo.main, "rev-parse", "topic");
    const { run, tried } = letGoAfterFirst(await hold("refs/heads/topic"), "update-ref");
    expect(await createAbandonGit(createMergeGit("git", run)).deleteBranch(repo.main, "topic", tip)).toBeNull();
    expect(tried).toHaveLength(2);
    expect(git(repo.main, "branch", "--list", "topic")).toBe("");
  });
});

describe("discarding a copy's changes (repo-git.ts)", () => {
  it("restores a tracked file once another git lets go of the index", async () => {
    await writeFile(join(repo.main, "notes.txt"), "changed\n");
    git(repo.main, "add", "notes.txt");
    const { run, tried } = letGoAfterFirst(await hold("index"), "restore");
    await createRepoGit("git", run).restore(repo.main, "notes.txt", true);
    expect(tried).toHaveLength(2);
    expect(await readFile(join(repo.main, "notes.txt"), "utf8")).toBe("one\n");
    expect(git(repo.main, "status", "--porcelain")).toBe("");
  });

  it("takes a new file out of the index once another git lets go of it", async () => {
    await writeFile(join(repo.main, "new.txt"), "new\n");
    git(repo.main, "add", "new.txt");
    const { run, tried } = letGoAfterFirst(await hold("index"), "rm");
    await createRepoGit("git", run).restore(repo.main, "new.txt", false);
    expect(tried).toHaveLength(2);
    expect(git(repo.main, "status", "--porcelain")).toBe("");
  });
});

describe("making and removing a worktree (own-commits.ts, as Start and a preview do)", () => {
  it("adds a worktree on a new branch once another git lets go of the branch", async () => {
    const folder = resolve(repo.root, "made");
    const { run, tried } = letGoAfterFirst(await hold("refs/heads/made"), "worktree");
    const added = await moveRefs((dir, args) => run("git", dir, args), repo.main, [
      "worktree",
      "add",
      "-b",
      "made",
      folder,
      "main",
    ]);
    expect(added.code).toBe(0);
    expect(tried).toHaveLength(2);
    expect(git(folder, "rev-parse", "--abbrev-ref", "HEAD")).toBe("made");
  });
});
