import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { git, tryGit } from "./draft-project.ts";
import { appsOpen } from "./evidence.ts";
import { failTeardown, removeWhenAppsClosed } from "./temp-dirs.ts";

/** The waits before each try at what a refused removal left: one at once, then 20 more 100 ms apart. */
const WAITS: readonly number[] = [0, ...Array.from({ length: 20 }, () => 100)];

/** Tries once to remove what git left of a worktree: its folder and its registration (`admin`). Why not, or null. */
async function removeLeft(dir: string, side: string, admin: string): Promise<string | null> {
  try {
    await rm(side, { recursive: true, force: true });
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  if (existsSync(admin)) tryGit(dir, "worktree", "prune");
  return existsSync(admin) ? `${admin} is still there` : null;
}

/**
 * Removes the worktree `side` that a test added to the repository in `dir` (BUG-87). Windows won't delete a folder that
 * is a running process's working folder, and git doesn't wait for it: it fails with "Permission denied" after it has
 * deleted what it could and dropped the worktree's registration, so the same command again only says "is not a working
 * tree". What git left is removed here instead, with a bounded number of tries. A removal that stays refused throws
 * git's own error, with what is still in the way.
 *
 * A removal git refuses before it deletes anything isn't tried again: with `force` false, one of a worktree with changes
 * nobody committed.
 */
export async function removeWorktree(dir: string, side: string, { force = true } = {}): Promise<void> {
  const admin = tryGit(side, "rev-parse", "--absolute-git-dir");
  try {
    git(dir, "worktree", "remove", ...(force ? ["--force"] : []), side);
  } catch (refused) {
    // Still a worktree, so git deleted nothing. That both folders exist doesn't say so: git leaves both, emptied, when
    // both are held.
    if (admin === null || tryGit(side, "rev-parse", "--absolute-git-dir") === admin) throw refused;
    const from = Date.now();
    let left: string | null = null;
    for (const ms of WAITS) {
      await new Promise((resolve) => setTimeout(resolve, ms));
      left = await removeLeft(dir, side, admin);
      if (left !== null) continue;
      // Kept in the run's output: what held the folder in BUG-87 couldn't be named, and this says when it happens.
      process.stderr.write(`Git was refused ${side}, removed ${Date.now() - from} ms later (BUG-87).\n`);
      return;
    }
    if (refused instanceof Error) refused.message += `\n\nStill refused after ${WAITS.length} more tries: ${left}`;
    throw refused;
  }
}

/**
 * Removes the worktree `side` in a spec's teardown. After a failed step the app is still open and may hold the folder,
 * so, as with a spec's other folders (BUG-38), it goes once the app has closed; its registration goes with the
 * repository. A removal that stays refused fails the test from the fixture's teardown: thrown here, in `finally`, it
 * would replace the step's error and skip the spec's other removals.
 */
export async function disposeWorktree(dir: string, side: string): Promise<void> {
  if (appsOpen()) await removeWhenAppsClosed(side);
  else await removeWorktree(dir, side).catch(failTeardown);
}
