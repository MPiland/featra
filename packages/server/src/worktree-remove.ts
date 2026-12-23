/**
 * Removing a worktree Featra made (BUG-90): a merged or abandoned story's, a failed start's, a temporary checkout. The
 * one place that finishes a removal git gave up halfway. Windows won't delete a folder a running process has as its
 * working folder, or a file it has open. `git worktree remove` doesn't wait for it: it deletes what it can, drops the
 * worktree's registration and fails with "failed to delete", and run again it only says "is not a working tree".
 *
 * What git left is deleted here only when git itself said that it failed to delete it and no longer has the folder as
 * that worktree: git was then already deleting all of it. After any other refusal, or when git can't say, everything
 * stays as it is.
 */
import { lstat, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import { isRecord } from "@featra/work-format";
import { LOCK_WAITS, type GitOptions, type Run } from "./git-run.ts";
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

const GONE: FolderRemoval = { dropped: true, note: null };
/** Git's own words once it has started deleting, in English since `removeWorktree` asks for them so. */
const FAILED_TO_DELETE = /^error: failed to delete /m;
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

/** Deletes `folder`, never what a link or junction in it leads to; what the system said when it couldn't. */
const deleteFolder = (folder: string) =>
  rm(folder, { recursive: true, force: true }).then(
    () => null,
    (err: unknown) => ({ busy: isRecord(err) && err.code === "EBUSY" }),
  );

/**
 * `git worktree remove --force` of `folder`, a worktree of the repository at `top`, then of what a removal git gave up
 * halfway left, tried at once and again after each of `waits`. Only this worktree's registration goes: a
 * `worktree prune` would also drop those of the user's worktrees whose folder is only away, as on an unplugged drive.
 */
export async function removeWorktree(
  git: Git,
  top: string,
  folder: string,
  waits: readonly number[] = LOCK_WAITS,
): Promise<FolderRemoval> {
  // By its real path, as git lists it.
  const at = await realpath(folder).catch(() => folder);
  /** Whether git has the folder as a worktree; null when it can't say. */
  const registered = async (): Promise<boolean | null> => {
    const r = await git(top, ["worktree", "list", "--porcelain"]);
    return r.code === 0 ? worktreeFolders(r.stdout).some((f) => samePath(f, at)) : null;
  };
  let deleting = false;
  // Watched run by run: the one after git gave up says something else.
  const watched = async (dir: string, args: string[]) => {
    const r = await git(dir, args, ENGLISH);
    deleting ||= r.code !== 0 && FAILED_TO_DELETE.test(r.stderr);
    return r;
  };
  const remove = (patience?: readonly number[]) =>
    moveRefs(watched, top, ["worktree", "remove", "--force", folder], patience);

  const known = await registered();
  if ((await remove()).code === 0) return GONE;
  const stays: FolderRemoval = { dropped: false, note: FOLDER_NOTES.folder(folder) };
  // Not known to git by this path before, so git not listing it now would say nothing.
  if (!deleting || known !== true) return stays;

  let has: boolean | null = true;
  let busy = false;
  for (const ms of [0, ...waits]) {
    if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
    // Asked before every try: a worktree someone made there meanwhile is never touched.
    has = await registered();
    if (has === null || (has && (await isThere(join(at, ".git"))))) return stays;
    const refused = await deleteFolder(at);
    busy = refused?.busy ?? false;
    // Its registration was held too: with the folder gone, git drops it, and only it.
    if (refused === null && (!has || (await remove([])).code === 0)) {
      has = false;
      break;
    }
  }
  // The registration went in a run that failed, which `moveRefs` doesn't tell the Work list's watches: this does.
  if (!has) await moveRefs(git, top, ["worktree", "list", "--porcelain"], []);
  if (!(await isThere(at))) return { dropped: !has, note: null };
  return { dropped: !has, note: busy ? FOLDER_NOTES.inUse(folder) : stays.note };
}
