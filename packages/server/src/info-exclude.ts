/** What git leaves out of its status and `add -A` in every checkout of a repository, with nothing to commit for it. */
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { TEMP_FILES } from "./atomic-write.ts";
import type { Must } from "./card-commit.ts";
import { failed } from "./git-run.ts";
import { isGone } from "./nested-repos.ts";
import { loggedError } from "./plain-error.ts";

/** Adds `pattern` to the `info/exclude` of the repository of the checkout at `top`, once. */
export async function excludeInGit(git: Must, top: string, pattern: string): Promise<void> {
  // Absolute, whatever the checkout: in a linked worktree the path is the repository's own `info/exclude`.
  const r = await git(top, ["rev-parse", "--path-format=absolute", "--git-path", "info/exclude"]);
  if (r.code !== 0) throw failed("git rev-parse", r);
  const file = resolve(top, r.stdout.trim());
  const have = await readFile(file, "utf8").catch((err: unknown) => {
    // One that only can't be read has the user's own lines, which a write would drop.
    if (!isGone(err)) throw err;
    return "";
  });
  if (have.split(/\r?\n/).some((line) => line.trim() === pattern)) return;
  await mkdir(dirname(file), { recursive: true });
  // Only added to, so another writer's line, or one that isn't UTF-8, stays as it is.
  await appendFile(file, `${have === "" || have.endsWith("\n") ? "" : "\n"}${pattern}\n`);
}

/**
 * Has git leave out the temporary files Featra saves through, so that one is never listed as the user's, or committed by
 * an agent's `git add -A` (BUG-134). What it is for goes on when this can't be written: it is only logged.
 */
export const excludeTempFiles = (git: Must, top: string, log: (message: string) => void): Promise<void> =>
  excludeInGit(git, top, TEMP_FILES).catch((err: unknown) =>
    log(`Git couldn't be told to leave out Featra's temporary files: ${loggedError(err)}`),
  );
