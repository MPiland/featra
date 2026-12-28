/** Putting a draft back as it was when approving it fails (STORY-51, BUG-99): its files, and git's index for them. */
import { rm } from "node:fs/promises";
import { ApiError } from "./api-error.ts";
import { writeAtomic } from "./atomic-write.ts";
import type { Must } from "./card-commit.ts";
import { onDisk, putBack } from "./checkout-files.ts";
import { putEntries, type Entries } from "./checkout-index.ts";
import { failed } from "./git-run.ts";
import { loggedError, plainError } from "./plain-error.ts";

/** A draft's file: what it held, and what Featra did to it: wrote `ours` (its own text, when it left it), or deleted it. */
export interface Touched {
  path: string;
  file: string;
  bytes: Buffer;
  ours: string | null;
}

const plainly = (err: unknown) => plainError(err).message;

/** A card that couldn't be put back, and why. The error doesn't always name it: a full disk's names none. */
interface Unrestored {
  path: string;
  err: unknown;
}

/** Those of `files` that `work` failed for. */
async function eachOf<T extends { path: string }>(files: readonly T[], work: (file: T) => Promise<void>) {
  const done = await Promise.allSettled(files.map(work));
  return files.flatMap(({ path }, i): Unrestored[] => {
    const r = done[i];
    return r?.status === "rejected" ? [{ path, err: r.reason }] : [];
  });
}

/** Each of `errs` once, as `of` words it. */
export const reasonsSaid = (errs: readonly unknown[], of: (err: unknown) => string) =>
  [...new Set(errs.map(of))].join(" ");

/** Every card in `unrestored`, then each reason once, as `of` words it: first why it all began, when that is given. */
export function unrestoredSaid(
  unrestored: readonly Unrestored[],
  of: (err: unknown) => string,
  ...began: unknown[]
): string {
  const reasons = reasonsSaid([...began, ...unrestored.map((u) => u.err)], of);
  return `${unrestored.map((u) => u.path).join(", ")}. ${reasons}`;
}

/**
 * Puts `files` back as they were, unless another program has written one since, and the index entries of `paths` as
 * `before` has them; no `paths`, the index is left alone. `left` are the paths it left as another program wrote them.
 * Tries files and index both; `failed` says which couldn't be put back, so the caller can be honest about what is left,
 * with the system's own words as its `detail`.
 */
export async function restoreDraft(
  git: Must,
  root: string,
  files: readonly Touched[],
  paths: readonly string[],
  before: Entries,
): Promise<{ left: string[]; failed: ApiError | null }> {
  const problems: { message: string; detail: string }[] = [];
  const left: string[] = [];
  const back = async ({ path, file, bytes, ours }: Touched) => {
    if (ours === null) {
      if ((await onDisk(file)) === null) await writeAtomic(file, bytes);
    } else if (!(await putBack(file, ours, bytes))) left.push(path);
  };
  const unrestored = await eachOf(files, back);
  if (unrestored.length > 0) {
    const said = (of: (err: unknown) => string) => `Restoring the card files failed: ${unrestoredSaid(unrestored, of)}`;
    problems.push({ message: said(plainly), detail: said(loggedError) });
  }
  if (paths.length > 0) {
    try {
      const r = await git(root, ["reset", "-q", "--", ...paths]);
      if (r.code !== 0) throw failed("git reset", r);
      const entries = [...before.values()].flat();
      if (entries.length > 0) await putEntries(git, root, entries);
    } catch (err) {
      const what = "Restoring the index failed:";
      problems.push({ message: `${what} ${plainly(err)}`, detail: `${what} ${loggedError(err)}` });
    }
  }
  const all = (of: "message" | "detail") => problems.map((p) => p[of]).join(" ");
  return { left, failed: problems.length > 0 ? new ApiError(all("message"), all("detail")) : null };
}

/**
 * Deletes `files`, all or none: when one can't be, those it deleted are written again, unless another program wrote one
 * since. Why each that stopped it couldn't be, and the files that didn't go back; null once all are deleted.
 */
export async function deleteDraft(
  files: readonly Pick<Touched, "path" | "file" | "bytes">[],
  write: (file: string, text: string | Buffer) => Promise<void>,
): Promise<{ errs: unknown[]; unrestored: Unrestored[] } | null> {
  const kept = await eachOf(files, ({ file }) => rm(file));
  if (kept.length === 0) return null;
  const deleted = files.filter(({ path }) => !kept.some((k) => k.path === path));
  const unrestored = await eachOf(deleted, async ({ file, bytes }) => {
    if ((await onDisk(file)) === null) await write(file, bytes);
  });
  return { errs: kept.map((k) => k.err), unrestored };
}
