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

/**
 * Puts `files` back as they were, unless another program has written one since, and the index entries of `paths` as
 * `before` has them; no `paths`, the index is left alone. The paths it left as another program wrote them. Tries files
 * and index both and throws, saying which failed, so the caller can be honest about what is left; the system's own words
 * are the error's `detail`.
 */
export async function restoreDraft(
  git: Must,
  root: string,
  files: readonly Touched[],
  paths: readonly string[],
  before: Entries,
): Promise<string[]> {
  const problems: { message: string; detail: string }[] = [];
  const failure = (what: string, err: unknown) =>
    problems.push({ message: `${what} ${plainError(err).message}`, detail: `${what} ${loggedError(err)}` });
  const left: string[] = [];
  const back = async ({ path, file, bytes, ours }: Touched) => {
    if (ours === null) {
      if ((await onDisk(file)) === null) await writeAtomic(file, bytes);
    } else if (!(await putBack(file, ours, bytes))) left.push(path);
  };
  try {
    await Promise.all(files.map(back));
  } catch (err) {
    failure("Restoring the card files failed:", err);
  }
  if (paths.length > 0) {
    try {
      const r = await git(root, ["reset", "-q", "--", ...paths]);
      if (r.code !== 0) throw failed("git reset", r);
      const entries = [...before.values()].flat();
      if (entries.length > 0) await putEntries(git, root, entries);
    } catch (err) {
      failure("Restoring the index failed:", err);
    }
  }
  const all = (of: "message" | "detail") => problems.map((p) => p[of]).join(" ");
  if (problems.length > 0) throw new ApiError(all("message"), all("detail"));
  return left;
}

const why = (r: PromiseSettledResult<unknown> | undefined) => (r?.status === "rejected" ? r : null);

/**
 * Deletes `files`, all or none: when one can't be, those it deleted are written again, unless another program wrote one
 * since. What stopped it, and what kept each file that didn't go back from it; null once all are deleted.
 */
export async function deleteDraft(
  files: readonly Pick<Touched, "file" | "bytes">[],
  write: (file: string, text: string | Buffer) => Promise<void>,
): Promise<{ err: unknown; unrestored: unknown[] } | null> {
  const gone = await Promise.allSettled(files.map((f) => rm(f.file)));
  const stopped = why(gone.find(why));
  if (!stopped) return null;
  const back = await Promise.allSettled(
    files.map(async ({ file, bytes }, i) => {
      if (!why(gone[i]) && (await onDisk(file)) === null) await write(file, bytes);
    }),
  );
  return { err: stopped.reason, unrestored: back.flatMap((r) => (r.status === "rejected" ? [r.reason] : [])) };
}
