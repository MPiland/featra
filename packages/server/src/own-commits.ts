/**
 * Featra's own commits, heard by the Work list's watches (BUG-61, ADR 0066). A commit Featra publishes onto a branch
 * nobody has checked out moves only a ref, which a file watcher can hear late (macOS) or not at all, and a rescan
 * reuses git's last answer until one hears it (ADR 0016): a writer reading the card again right after would see the old
 * copy and be refused as "moved". So every git Featra runs that moves a branch or a worktree goes through `moveRefs`,
 * which says here that it moved, and every watch of that repository reads git again at its next scan. It is the
 * process's one channel because the writers and the watches are made apart; the repository's shared git folder is what
 * they both know it by.
 */
import { resolve } from "node:path";
import type { Run } from "./git-run.ts";

/** Hears the shared git folder (`common`) of a repository Featra just moved a branch or worktree in. */
export type OwnCommitListener = (common: string) => void;

/** Runs `git <args>` in a folder, as the caller runs git (its command, its fake in tests). */
export type RunGit = (dir: string, args: string[]) => Promise<Run>;

const listeners = new Set<OwnCommitListener>();

/** Calls `listener` after each branch or worktree Featra moves, until the returned stop. */
export function onOwnCommit(listener: OwnCommitListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Featra moved a branch or worktree in the repository whose shared git folder is `common`: every listener hears it, now. */
export function ownCommit(common: string): void {
  const key = resolve(common);
  for (const listener of listeners) listener(key);
}

/**
 * Runs `git <args>` in `dir` through `run`: a git that moves one of the repository's branches or worktrees (a commit,
 * an `update-ref`, a fast-forward, a branch or worktree made or removed). Once it succeeds, every watch of the
 * repository hears it before this returns. What it returns is git's own result.
 */
export async function moveRefs(run: RunGit, dir: string, args: string[]): Promise<Run> {
  const moved = await run(dir, args);
  if (moved.code !== 0) return moved;
  const common = await run(dir, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  if (common.code === 0) ownCommit(common.stdout.trim());
  return moved;
}
