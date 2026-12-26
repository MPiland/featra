/**
 * What git hasn't finished in a checkout: a rebase or merge, a commit being copied or undone, patches being applied, or
 * a search through the commits (`git bisect`). Read from the files git keeps for them, so no git is started. What can't
 * be read throws, so nobody takes it for finished.
 */
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { isRecord } from "@featra/work-format";

/**
 * Where git keeps each, and the file that tells one from the next: for a rebase or merge, the changed files it put
 * aside (`--autostash`), which git shows nowhere else. `rebase-apply` is also `git am`'s.
 */
const UNFINISHED = [
  ["rebase-merge", "rebase-merge/autostash"],
  ["rebase-apply", "rebase-apply/autostash"],
  ["MERGE_AUTOSTASH", "MERGE_AUTOSTASH"],
  ["MERGE_HEAD", "MERGE_HEAD"],
  ["CHERRY_PICK_HEAD", "CHERRY_PICK_HEAD"],
  ["REVERT_HEAD", "REVERT_HEAD"],
  // Several commits copied or undone, between two of them.
  ["sequencer", "sequencer/todo"],
] as const;

/** Each names the branch that the checkout is off until it is finished. */
export const REBASED = ["rebase-merge/head-name", "rebase-apply/head-name"] as const;
export const SEARCHED = "BISECT_START";

const gone = (err: unknown) => isRecord(err) && err.code === "ENOENT";

async function isThere(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (err) {
    if (gone(err)) return false;
    throw err;
  }
}

/** What tells the unfinished work in the checkout of `gitDir`; null when there is none. A search isn't work. */
export async function unfinishedIn(gitDir: string): Promise<string | null> {
  // Every checkout has one: without it this isn't one, and finding nothing in it would say nothing.
  await lstat(join(gitDir, "HEAD"));
  const found: string[] = [];
  for (const [name, tells] of UNFINISHED) {
    if (await isThere(join(gitDir, name)))
      found.push(`${name} ${await readFile(join(gitDir, tells), "utf8").catch(() => "")}`);
  }
  return found.length === 0 ? null : found.join("\n");
}

/** Whether a search through the commits isn't finished in the checkout of `gitDir`. */
export const searchingIn = (gitDir: string): Promise<boolean> => isThere(join(gitDir, SEARCHED));

/**
 * The branch the checkout of `gitDir` is off, as the first of `files` that names one has it; null when none does. A
 * rebase names none (`detached HEAD`) when it was begun in a search, which had taken the checkout off its branch before.
 */
export async function branchIn(gitDir: string, files: readonly string[]): Promise<string | null> {
  for (const file of files) {
    const text = await readFile(join(gitDir, file), "utf8").catch(() => null);
    const branch = text?.trim().replace(/^refs\/heads\//, "");
    if (branch && branch !== "detached HEAD") return branch;
  }
  return null;
}
