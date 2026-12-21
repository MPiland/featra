/**
 * BUG-34 review: what counts as another process holding what git needs is git's own words for it, not a word that
 * happens to be in a path, a file list or a hook's output. A held lock is "Unable to create '….lock': <reason>"; a file
 * held is the system's reason ending git's line. A lock git may not create ("Permission denied") is waited for, as
 * Windows refuses a file for a moment so, but said in git's words: it may be no one's to write. Real git in a temporary
 * repository; the first test's runs are git's own text.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { failedRun, GIT_BUSY, lockHeld, runGit, saysBusy } from "../src/git-run.ts";
import { place, type PlaceGit } from "../src/branch-place.ts";
import { createMergeGit } from "../src/merge-git.ts";
import { mustMove } from "../src/own-commits.ts";
import { cardRepo, withIdentity, type CardRepo } from "./card-repo.ts";
import { withoutInheritedGitConfig } from "./git-config-env.ts";

let repo: CardRepo;
const git = (cwd: string, ...args: string[]) => repo.git(cwd, ...args).trim();
const run = (dir: string, args: string[]) => runGit("git", dir, args);

beforeEach(async () => {
  repo = await cardRepo();
  withIdentity(repo);
  await mkdir(join(repo.main, "src"), { recursive: true });
  await writeFile(join(repo.main, "src", "BusySpinner.tsx"), "one\n");
  repo.commit(repo.main, "start");
});
afterEach(() => repo.dispose());

describe("a lock git may not create", () => {
  const denied = {
    code: 128,
    stdout: "",
    stderr: "fatal: Unable to create '/repo/.git/refs/heads/topic.lock': Permission denied\n",
  };
  const args = ["update-ref", "refs/heads/topic", "abc", "def"];

  it("is waited for, but said in git's own words, not as git being busy", () => {
    expect(lockHeld(args, denied)).toBe(true);
    expect(saysBusy(args, denied)).toBe(false);
    expect(failedRun(args, denied).message).toBe(
      "git update-ref failed: fatal: Unable to create '/repo/.git/refs/heads/topic.lock': Permission denied",
    );
  });

  it("isn't told as local changes to commit or stash when a branch is placed: git's words are", async () => {
    // Git is the platform here: a ref write whose lock git may not create, however long it waits.
    const g: PlaceGit = {
      git: async () => ({ code: 0, stdout: "", stderr: "" }),
      move: async () => denied,
      commitOf: async () => "def",
      checkoutOf: async () => null,
    };
    await expect(place(g, "/repo", "topic", "abc", "def", false)).rejects.toThrow(
      "git update-ref failed: fatal: Unable to create '/repo/.git/refs/heads/topic.lock': Permission denied",
    );
  });
});

describe("words in a path or a file list", () => {
  it("leave a fast-forward refused by local changes to a file named Busy… as busy, not git being busy", async () => {
    const old = git(repo.main, "rev-parse", "HEAD");
    await writeFile(join(repo.main, "src", "BusySpinner.tsx"), "two\n");
    repo.commit(repo.main, "next");
    const commit = git(repo.main, "rev-parse", "HEAD");
    git(repo.main, "reset", "-q", "--hard", old);
    await writeFile(join(repo.main, "src", "BusySpinner.tsx"), "a local change\n");

    await expect(createMergeGit("git").publish(repo.main, "main", commit, old)).resolves.toBe(false);
    expect(git(repo.main, "rev-parse", "main")).toBe(old);
  });

  it("leave a worktree whose folder is there, named …-busy, failing with git's own error", async () => {
    const folder = join(repo.root, "worktrees", "STORY-5-show-when-git-is-busy");
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "kept.txt"), "kept\n");
    git(repo.main, "branch", "story/5");
    const failure = await mustMove(run, repo.main, ["worktree", "add", folder, "story/5"]).then(
      () => null,
      (err: unknown) => err,
    );
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toMatch(/^git worktree failed: [\s\S]*already exists/);
    expect((failure as Error).message).not.toBe(GIT_BUSY);
  });
});

describe("a post-checkout hook that fails, naming a lock", () => {
  withoutInheritedGitConfig();
  it("runs once: a worktree git made isn't made again, and the hook's own error is said", async () => {
    const hooks = join(repo.root, "hooks");
    const count = join(repo.root, "hook-runs.txt").replace(/\\/g, "/");
    await mkdir(hooks, { recursive: true });
    const say = "fatal: Unable to create '$PWD/yarn.lock': File exists.";
    await writeFile(join(hooks, "post-checkout"), `#!/bin/sh\necho ran >> "${count}"\necho "${say}" >&2\nexit 1\n`, {
      mode: 0o755,
    });
    git(repo.main, "config", "core.hooksPath", hooks.replace(/\\/g, "/"));
    const folder = join(repo.root, "worktrees", "hooked");

    const adding = mustMove(run, repo.main, ["worktree", "add", "-b", "story/hooked", folder, "main"]);
    await expect(adding).rejects.toThrow(/yarn\.lock': File exists\./);
    expect((await readFile(count, "utf8")).trim().split("\n")).toEqual(["ran"]);
  });
});
