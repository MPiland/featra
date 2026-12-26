/**
 * The git repositories and worktrees inside a story's folder (BUG-93), wherever they are: `git status` leaves out the
 * folders git ignores, where tools and agents put them. Every folder is read, `node_modules` included, since anyone can
 * have made a repository there, and so is a repository's own folder: people keep worktrees in a bare one. Only folders
 * are read, never files, and no link or junction is followed.
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { isRecord } from "@featra/work-format";

export interface FoundRepos {
  /** The folders, but the first one looked in, that have a `.git`: a repository's, a worktree's or a submodule's. */
  checkouts: string[];
  /** The folders that are a repository's own: a `.git`, a bare repository, or a submodule's inside another's. */
  gitDirs: string[];
  /** The folders that can't be read, so nobody can say what is in them. */
  unread: string[];
  /** Whether every folder was looked in. */
  whole: boolean;
}

/** How many folders are read at once: few, so the server's other file work never waits behind a whole tree. */
const AT_ONCE = 8;

/** What git needs to take a folder for a repository's own. */
const GIT_DIR = ["head", "objects", "refs"] as const;

export const isGone = (err: unknown) => isRecord(err) && (err.code === "ENOENT" || err.code === "ENOTDIR");

/** Once `signal` stops: what a file system that doesn't answer is waited for no longer than. */
export const stopped = (signal: AbortSignal): Promise<void> =>
  new Promise((end) => {
    if (signal.aborted) end();
    else signal.addEventListener("abort", () => end(), { once: true });
  });

/**
 * The repositories in `folder`, whose own `.git` doesn't count. Stops when `signal` does, with what it found by then,
 * and says so.
 */
export async function findRepos(folder: string, signal: AbortSignal): Promise<FoundRepos> {
  const found: FoundRepos = { checkouts: [], gitDirs: [], unread: [], whole: true };
  const visit = async (dir: string): Promise<string[]> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch((err: unknown) => {
      if (!isGone(err)) found.unread.push(dir);
      return [];
    });
    const names = new Set(entries.map((e) => e.name.toLowerCase()));
    if (GIT_DIR.every((name) => names.has(name))) found.gitDirs.push(dir);
    if (dir !== folder && names.has(".git")) found.checkouts.push(dir);
    return entries.filter((e) => e.isDirectory()).map((e) => join(dir, e.name));
  };
  const next = [folder];
  const late = stopped(signal).then(() => null);
  while (next.length > 0) {
    const inside = signal.aborted ? null : await Promise.race([Promise.all(next.splice(-AT_ONCE).map(visit)), late]);
    // A copy: a folder that answers after all would still add to it.
    if (inside === null) return structuredClone({ ...found, whole: false });
    next.push(...inside.flat());
  }
  return found;
}
