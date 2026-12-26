/**
 * How the BUG-93 tests make what is inside a story's folder: real repositories, worktrees and submodules, each made in
 * `dir` by the git a user would run. `up` is the remote they are cloned from.
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect } from "vitest";
import type { CardRepo } from "./card-repo.ts";

export interface Site {
  repo: CardRepo;
  /** The story's worktree. */
  folder: string;
  /** Where the place goes: an ignored folder in it, not there yet. */
  dir: string;
  /** The remote's folder, and its URL. */
  up: string;
  url: string;
}

export const text = (dir: string, name = "wip.txt") => writeFile(join(dir, name), "not saved anywhere else\n");

/** The remote: `main` with two commits, and a tag `off` on a commit that no branch has. */
export async function remoteRepo(repo: CardRepo) {
  const up = join(repo.root, "up");
  await mkdir(up);
  repo.git(up, "init", "-q", "-b", "main");
  await writeFile(join(up, ".gitignore"), "build/\n");
  repo.commit(up, "one");
  await text(up, "a.txt");
  repo.commit(up, "two");
  repo.git(up, "checkout", "-q", "--detach");
  repo.commit(up, "off");
  repo.git(up, "tag", "off");
  repo.git(up, "checkout", "-q", "main");
  return { up, url: pathToFileURL(up).href };
}

export const init = async ({ repo, dir }: Site) => {
  await mkdir(dir, { recursive: true });
  repo.git(dir, "init", "-q", "-b", "main");
};
export const clone = async ({ repo, folder, dir, url }: Site, ...options: string[]) => {
  repo.git(folder, "clone", "-q", ...options, url, dir);
};
export const worktree = async ({ repo, dir }: Site, ...options: string[]) => {
  repo.git(repo.main, "worktree", "add", "-q", ...options, dir);
};
/** A bare clone that fetches as any other does, with a worktree inside its own folder, as people lay them out. */
export const bareWithWorktree = async (s: Site, ...options: string[]) => {
  await clone(s, "--bare", ...options);
  s.repo.git(s.dir, "config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*");
  s.repo.git(s.dir, "fetch", "-q");
  s.repo.git(s.dir, "worktree", "add", "-q", join(s.dir, "main"), "main");
  return join(s.dir, "main");
};
/** A clone with a commit on `topic`, its `main` checked out. */
export const cloneWithTopic = async (s: Site) => {
  await clone(s);
  s.repo.git(s.dir, "checkout", "-q", "-b", "topic");
  s.repo.commit(s.dir, "mine");
  s.repo.git(s.dir, "checkout", "-q", "main");
};
/** A clone whose only trace of a commit made in it is the tag `mine`. */
export const cloneWithTag = async (s: Site, logs: boolean) => {
  await clone(s);
  if (!logs) s.repo.git(s.dir, "config", "core.logAllRefUpdates", "false");
  const at = `${s.dir}-away`;
  s.repo.git(s.dir, "worktree", "add", "-q", "--detach", at);
  s.repo.commit(at, "mine");
  s.repo.git(at, "tag", "mine");
  s.repo.git(s.dir, "worktree", "remove", "--force", at);
};
/** A worktree whose changed file is only in a rebase that isn't finished. */
export const worktreeInRebase = async (s: Site) => {
  await writeFile(join(s.repo.main, "a.txt"), "a\n");
  s.repo.commit(s.repo.main, "a");
  await worktree(s, "-b", "wip");
  s.repo.commit(s.dir, "mine");
  await writeFile(join(s.dir, "a.txt"), "changed\n");
  // Stops at the command that fails.
  expect(() => s.repo.git(s.dir, "rebase", "-q", "--autostash", "--force-rebase", "-x", "false", "HEAD~1")).toThrow(
    /false/,
  );
  expect(s.repo.git(s.dir, "status", "--porcelain")).toBe("");
  // What it rebased so far is on the branch too, or not, by the second it ran in.
  s.repo.git(s.dir, "branch", "so-far");
};
/**
 * Stops the worktree at `folder` in a merge that put its changed files aside, where git shows none: a merge that keeps
 * every file as it is, not committed yet.
 */
export function mergePuttingAside(repo: CardRepo, folder: string) {
  const side = repo.git(folder, "commit-tree", "-p", "HEAD~1", "-m", "side", "HEAD^{tree}").trim();
  repo.git(folder, "merge", "-q", "--autostash", "--no-commit", "-s", "ours", side);
  expect(repo.git(folder, "status", "--porcelain")).toBe("");
}
/** A worktree whose changed file is only in a merge that isn't finished. */
export const worktreeInMerge = async (s: Site) => {
  await writeFile(join(s.repo.main, "a.txt"), "a\n");
  s.repo.commit(s.repo.main, "a");
  await worktree(s, "-b", "wip");
  await writeFile(join(s.dir, "a.txt"), "changed\n");
  mergePuttingAside(s.repo, s.dir);
};
/** A worktree with a patch that didn't apply, which `git am` waits with. */
export const worktreeInPatch = async (s: Site) => {
  await worktree(s, "-b", "wip");
  const patch = join(s.repo.root, "a.patch");
  const diff = "diff --git a/none.txt b/none.txt\n--- a/none.txt\n+++ b/none.txt\n@@ -1 +1 @@\n-one\n+two\n";
  await writeFile(patch, `From: A <a@example.invalid>\nSubject: [PATCH] a\n\n---\n${diff}`);
  expect(() => s.repo.git(s.dir, "am", "-q", patch)).toThrow(/none\.txt/);
  expect(s.repo.git(s.dir, "status", "--porcelain")).toBe("");
};
/** A worktree of the repository at `dir`, on a branch of its own, outside the story's folder; where it is. */
export const worktreeOutside = async ({ repo, dir }: Site) => {
  const at = join(repo.root, "outside");
  repo.git(dir, "worktree", "add", "-q", "-b", "outside", at, "main");
  return at;
};
/** Deletes a folder that git has just written, which Windows can hold for a moment. */
export const gone = (folder: string) => rm(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
/** The submodule at `sub` of the worktree `folder`, committed on its branch; the folder it is in. */
export const submodule = async ({ repo, folder, url }: Pick<Site, "repo" | "folder" | "url">, ...options: string[]) => {
  repo.git(folder, "-c", "protocol.file.allow=always", "submodule", "add", "-q", ...options, url, "sub");
  repo.commit(folder, "add sub");
  return join(folder, "sub");
};

export type Make = (site: Site) => Promise<unknown>;
