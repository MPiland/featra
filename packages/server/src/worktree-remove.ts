/**
 * Removing a worktree Featra made (BUG-90): a merged or abandoned story's, a failed start's, a temporary checkout. The
 * one place that finishes a removal git gave up halfway. Windows won't delete a folder a running process has as its
 * working folder, or a file it has open. `git worktree remove` doesn't wait for it: it deletes what it can, drops the
 * worktree's registration and fails with "failed to delete", and run again it only says "is not a working tree".
 *
 * What git left is deleted here only when git itself said that it failed to delete it, and git no longer lists the
 * folder as a worktree or lists it only because the registration was held too (its `.git` is gone): git was then
 * already deleting all of it. Anything put there since stays, and stops it (`leftovers.ts`, with the gaps that remain).
 * After any other refusal, or when git can't say, everything stays as it is.
 */
import { lstat, readFile, realpath } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { isRecord } from "@featra/work-format";
import { BUSY_RETRY, FAILED_TO_DELETE, type GitOptions, type Run } from "./git-run.ts";
import { anySince, deleteListed, entryAt, listing, onlyFrom, same, type Listing } from "./leftovers.ts";
import { moveRefs } from "./own-commits.ts";
import { samePath } from "./same-path.ts";

export const FOLDER_NOTES = {
  folder: (path: string) => `The story's folder ${path} is still there.`,
  inUse: (path: string) =>
    `The story's folder ${path} is in use, so it's still there. Close what's using it, then delete it.`,
} as const;

export interface FolderRemoval {
  /** Whether git let the worktree go, so its branch can go too, whatever is left of the folder. */
  dropped: boolean;
  /** What to tell the user while the folder is still there; null once it is gone. */
  note: string | null;
}

type Git = (root: string, args: string[], options?: GitOptions) => Promise<Run>;

/**
 * How long tries of what git left are begun, counted from git's refusal. One begun by then is finished, however long it
 * takes: 30,000 files took about 9 seconds.
 */
const TRY_MS = 2000;
/** So that git's words are the ones `FAILED_TO_DELETE` knows. */
const ENGLISH = { env: { LC_ALL: "C" } };

/** The folders in the output of `git worktree list --porcelain`. */
export const worktreeFolders = (porcelain: string): string[] =>
  porcelain
    .split(/\r?\n/)
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length).trim());

/** Whether `file` is there; one that can't be looked at counts as there. */
const isThere = (file: string) =>
  lstat(file).then(
    () => true,
    (err: unknown) => !(isRecord(err) && err.code === "ENOENT"),
  );

/** Whether `path` is a repository's or a worktree's `.git`. */
const isGit = (path: string) => basename(path).toLowerCase() === ".git";

/** The folder in the repository's own `worktrees/` that registers the worktree at `at`; null when it can't be told. */
async function registrationOf(at: string): Promise<string | null> {
  const pointer = await readFile(join(at, ".git"), "utf8").catch(() => "");
  const named = /^gitdir: (.+?)\r?\n?$/.exec(pointer)?.[1];
  const folder = named ? resolve(at, named) : null;
  return folder && basename(dirname(folder)) === "worktrees" ? folder : null;
}

/**
 * `git worktree remove --force` of `folder`, a worktree of the repository at `top`, then of what a removal git gave up
 * halfway left, tried at once and again for `TRY_MS`. Git's own removal is never run again after that, since it would
 * take whatever is at that path by then. Only this worktree's registration goes: a `worktree prune` would also drop
 * those of the user's worktrees whose folder is only away, as on an unplugged drive.
 */
export async function removeWorktree(git: Git, top: string, folder: string): Promise<FolderRemoval> {
  // By its real path, as git lists it.
  const at = await realpath(folder).catch(() => folder);
  const dotGit = join(at, ".git");
  /** Whether git has the folder as a worktree; null when it can't say. */
  const registered = async (): Promise<boolean | null> => {
    const r = await git(top, ["worktree", "list", "--porcelain"]);
    return r.code === 0 ? worktreeFolders(r.stdout).some((f) => samePath(f, at)) : null;
  };
  const ended = async (dropped: boolean, busy = false): Promise<FolderRemoval> => {
    if (!(await isThere(at))) return { dropped, note: null };
    return { dropped, note: busy ? FOLDER_NOTES.inUse(folder) : FOLDER_NOTES.folder(folder) };
  };

  const known = await registered();
  const ownGit = await entryAt(dotGit);
  const registration = await registrationOf(at);
  const since = Date.now();
  const removal = await moveRefs((dir, args) => git(dir, args, ENGLISH), top, [
    "worktree",
    "remove",
    "--force",
    folder,
  ]);
  if (removal.code === 0) return { dropped: true, note: null };
  // Not known to git by this path before, so git not listing it now would say nothing.
  if (!FAILED_TO_DELETE.test(removal.stderr) || known !== true) return ended(false);

  const until = Date.now() + TRY_MS;
  /** What is left now, of the folder and of its registration; null when that can't be read. */
  const whatIsLeft = async (): Promise<Listing | null> => {
    const inFolder = await listing(at);
    const inRegistration = registration ? await listing(registration) : new Map();
    return inFolder && inRegistration && new Map([...inFolder, ...inRegistration]);
  };
  const left = await whatIsLeft();
  // Another repository or worktree in it, or a file made or written since git began, isn't what git left.
  const foreign =
    !left ||
    anySince(left, since) ||
    [...left.keys()].some((path) => isGit(path) && path !== dotGit) ||
    (left.has(dotGit) && !same(left.get(dotGit), ownGit));

  let has: boolean | null = true;
  let busy = false;
  let stop = foreign;
  while (!stop) {
    // Only the last try tells: what it finds in use may be free by now.
    busy = false;
    has = await registered();
    // Git still has the worktree, whole: it deleted nothing after all.
    if (has === null || (has && (await isThere(dotGit)))) break;
    // Looked at last, right before the deletion: anything new or changed there is someone's, and it all stays.
    const now = await whatIsLeft();
    if (!left || !now || !onlyFrom(now, left)) break;
    // As first listed: by now, a file that had several names may have one.
    ({ busy } = await deleteListed(left));
    stop = (await whatIsLeft())?.size === 0 || Date.now() >= until;
    if (!stop) await new Promise((done) => setTimeout(done, BUSY_RETRY.retryDelay));
  }
  // Asked last: someone may have made a worktree there meanwhile, whose branch may be this one.
  if (has !== null) has = await registered();
  const dropped = has === false;
  // The registration went in a run that failed, which `moveRefs` doesn't tell the Work list's watches: this does.
  if (dropped) await moveRefs(git, top, ["worktree", "list", "--porcelain"], []);
  return ended(dropped, busy);
}
