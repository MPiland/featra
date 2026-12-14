/**
 * Which working tree has a branch: the one `git worktree list` says has it checked out, or one in the middle of
 * rebasing it (STORY-97 final review), which git lists as detached but which moves the branch when the rebase ends.
 * Featra never writes a branch under either.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Must } from "./card-commit.ts";

/** The folders in a worktree's git dir that a rebase in progress keeps, each naming the branch in `head-name`. */
const REBASES = ["rebase-merge", "rebase-apply"] as const;

/**
 * The branch ref the worktree at `path` is rebasing, or null when it isn't rebasing (or can't be read). A folder gone
 * from the disk, as a temporary checkout removed since git listed it, isn't rebasing: git can't even start in it.
 */
async function rebasing(git: Must, path: string): Promise<string | null> {
  const r = await git(path, ["rev-parse", "--absolute-git-dir"]).catch(() => null);
  if (r === null || r.code !== 0) return null;
  const dir = r.stdout.trim();
  for (const name of REBASES) {
    const head = await readFile(join(dir, name, "head-name"), "utf8").catch(() => null);
    if (head !== null) return head.trim();
  }
  return null;
}

/**
 * The working tree that has `branch` checked out, or is rebasing it; null when none has. `git` runs a git that may
 * fail; `must` one that may not.
 */
export async function checkoutOf(git: Must, must: Must, top: string, branch: string): Promise<string | null> {
  const ref = `refs/heads/${branch}`;
  const detached: string[] = [];
  for (const block of (await must(top, ["worktree", "list", "--porcelain"])).stdout.split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/);
    const path = lines.find((l) => l.startsWith("worktree "))?.slice("worktree ".length);
    if (path === undefined) continue;
    if (lines.includes(`branch ${ref}`)) return path;
    if (lines.includes("detached")) detached.push(path);
  }
  for (const path of detached) if ((await rebasing(git, path)) === ref) return path;
  return null;
}
