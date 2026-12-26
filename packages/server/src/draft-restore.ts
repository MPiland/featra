/** Putting a draft back as it was when approving it fails (STORY-51, BUG-99): its files, and git's index for them. */
import { errorMessage } from "@featra/work-format";
import { writeAtomic } from "./atomic-write.ts";
import type { Must } from "./card-commit.ts";
import { onDisk, putBack } from "./checkout-files.ts";
import { putEntries, type Entries } from "./checkout-index.ts";
import { failed } from "./git-run.ts";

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
 * and index both and throws, saying which failed, so the caller can be honest about what is left.
 */
export async function restoreDraft(
  git: Must,
  root: string,
  files: readonly Touched[],
  paths: readonly string[],
  before: Entries,
): Promise<string[]> {
  const problems: string[] = [];
  const left: string[] = [];
  const back = async ({ path, file, bytes, ours }: Touched) => {
    if (ours === null) {
      if ((await onDisk(file)) === null) await writeAtomic(file, bytes);
    } else if (!(await putBack(file, ours, bytes))) left.push(path);
  };
  try {
    await Promise.all(files.map(back));
  } catch (err) {
    problems.push(`Restoring the card files failed: ${errorMessage(err)}`);
  }
  if (paths.length > 0) {
    try {
      const r = await git(root, ["reset", "-q", "--", ...paths]);
      if (r.code !== 0) throw failed("git reset", r);
      const entries = [...before.values()].flat();
      if (entries.length > 0) await putEntries(git, root, entries);
    } catch (err) {
      problems.push(`Restoring the index failed: ${errorMessage(err)}`);
    }
  }
  if (problems.length > 0) throw new Error(problems.join(" "));
  return left;
}
