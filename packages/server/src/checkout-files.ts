/**
 * The files on disk around a commit of Featra's own text (BUG-99): putting them back when the commit is refused, and
 * telling the log of a version Featra found there and left, since only Featra's own text is ever committed.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { errorMessage } from "@featra/work-format";
import { writeAtomic } from "./atomic-write.ts";
import { CHECKOUT_MESSAGES } from "./checkout-read.ts";
import { folderGone, GitFailure } from "./git-run.ts";
import { sameCard } from "./same-card.ts";

/** The text on disk, or null when the file is gone. */
export const onDisk = (file: string): Promise<string | null> => readFile(file, "utf8").catch(() => null);

/**
 * Puts `before` back in `file`, where Featra wrote `ours`; false when another program has written another card there
 * since, which is left. A file that is gone stays gone: its folder may be going too.
 */
export async function putBack(file: string, ours: string, before: string | Buffer): Promise<boolean> {
  const now = await onDisk(file);
  if (now === null || now === before.toString()) return true;
  if (!sameCard(now, ours)) return false;
  await writeAtomic(file, before);
  return true;
}

/** Whether `root` has its `.git` still: a repository's own folder, or a file naming a git folder that is there. */
function isCheckout(root: string): boolean {
  const dotGit = join(root, ".git");
  try {
    if (statSync(dotGit).isDirectory()) return true;
    return existsSync(
      resolve(
        root,
        readFileSync(dotGit, "utf8")
          .replace(/^gitdir: /, "")
          .trim(),
      ),
    );
  } catch {
    return false;
  }
}

/** Why a commit in the checkout at `root` failed with `err`: git's own words, or that the checkout is gone. */
export function whyRefused(root: string, err: unknown): string {
  if (!existsSync(root)) return folderGone(root);
  // While git removes a worktree, its folder can be there still, whatever git said of the repository around it.
  if (!isCheckout(root)) return CHECKOUT_MESSAGES.left(root);
  return err instanceof GitFailure ? (err.run.stderr || err.run.stdout).trim() : errorMessage(err);
}

const listeners = new Set<(message: string) => void>();

/** Tells `listener` of each version of a card Featra left uncommitted, until the returned stop: the app's log. */
export function onLeftUncommitted(listener: (message: string) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Featra committed its own text of `path` in `root`, and another version is on disk, which stays there. */
export function leftUncommitted(root: string, path: string): void {
  const said = `${path} in ${root} was changed by a git hook or another program while Featra saved it. Featra committed its own version; the other one is left uncommitted.`;
  for (const listener of listeners) listener(said);
}
