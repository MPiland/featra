/**
 * Where git keeps what belongs to a checkout: the repository's own folder, the registration of a worktree in it, and the
 * worktrees it has. Read from git's files, so no git is started (BUG-93, BUG-98).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { lstat, readdir, readFile, realpath, stat } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import { isGone } from "./nested-repos.ts";

export const isThere = (path: string) =>
  lstat(path).then(
    () => true,
    () => false,
  );
const real = (path: string) => realpath(path).catch(() => null);

/** The path that `file` names after `prefix`, from the folder `from`; null when it names none that is there. */
async function pointed(file: string, prefix: string, from: string): Promise<string | null> {
  const text = await readFile(file, "utf8").catch(() => "");
  const to = text.startsWith(prefix) ? text.slice(prefix.length).trim() : "";
  return to === "" ? null : real(resolve(from, to));
}

/** The repository's own folder that the `.git` in `checkout` is or names. */
export async function gitDirOf(checkout: string): Promise<string | null> {
  const dotGit = join(checkout, ".git");
  const isDir = await stat(dotGit).then(
    (s) => s.isDirectory(),
    () => false,
  );
  return isDir ? real(dotGit) : pointed(dotGit, "gitdir:", checkout);
}

/** The folder in the repository's own `worktrees/` that registers the worktree at `at`; null when it can't be told. */
export async function registrationOf(at: string): Promise<string | null> {
  const folder = await gitDirOf(at);
  return folder && basename(dirname(folder)) === "worktrees" ? folder : null;
}

/** The repository that a worktree's `gitDir` belongs to: itself, unless it is a registration. Null when unknown. */
export const commonOf = async (gitDir: string): Promise<string | null> => {
  const file = join(gitDir, "commondir");
  return (await isThere(file)) ? pointed(file, "", gitDir) : gitDir;
};

/** Null for what is gone; any other error is thrown on, as it doesn't say that. */
const nullIfGone = (err: unknown): null => {
  if (isGone(err)) return null;
  throw err;
};

/** Where the worktree is that `registration` is for; null when it is gone. Throws when that can't be told. */
async function worktreeOf(registration: string): Promise<string | null> {
  const to = await readFile(join(registration, "gitdir"), "utf8").catch(nullIfGone);
  return to === null ? null : realpath(resolve(registration, to.trim())).catch(nullIfGone);
}

/** The repository's own folder of `checkout`, read at once; throws when it can't be told. */
function commonNow(checkout: string): string {
  const dotGit = join(checkout, ".git");
  if (statSync(dotGit).isDirectory()) return dotGit;
  const gitDir = resolve(
    checkout,
    readFileSync(dotGit, "utf8")
      .replace(/^gitdir:/, "")
      .trim(),
  );
  const file = join(gitDir, "commondir");
  return existsSync(file) ? resolve(gitDir, readFileSync(file, "utf8").trim()) : gitDir;
}

/**
 * Whether somebody locked the worktree at `folder`, which may be gone, in the repository `checkout` is of (BUG-144).
 * Read at once, as a message is made of it; false when it can't be told.
 */
export function lockedWorktree(checkout: string, folder: string): boolean {
  try {
    const worktrees = join(commonNow(checkout), "worktrees");
    return readdirSync(worktrees).some((name) => {
      const registration = join(worktrees, name);
      const file = join(registration, "gitdir");
      if (!existsSync(join(registration, "locked")) || !existsSync(file)) return false;
      // The same path as git lists it by, but for how each platform writes one.
      return relative(dirname(resolve(registration, readFileSync(file, "utf8").trim())), resolve(folder)) === "";
    });
  } catch {
    return false;
  }
}

/**
 * The worktrees of the repository at `gitDir` that don't go with it: those that are there, or can't be read, so nobody
 * knows that they are gone, or that somebody locked. Null when it can't be told which it has.
 */
export async function worktreesElsewhere(gitDir: string, goes: (path: string) => boolean): Promise<string[] | null> {
  const names = await readdir(join(gitDir, "worktrees")).catch((err: unknown) => (isGone(err) ? [] : null));
  if (names === null) return null;
  const elsewhere: string[] = [];
  for (const name of names) {
    const registration = join(gitDir, "worktrees", name);
    const at = await worktreeOf(registration).catch(() => undefined);
    const stays = at === null ? await isThere(join(registration, "locked")) : at === undefined || !goes(at);
    if (stays) elsewhere.push(name);
  }
  return elsewhere;
}
