/**
 * A worktree whose registration under `.git/worktrees` is only half there (BUG-108), as git leaves it for a moment
 * while it makes one: it creates `commondir` and then writes it, and `git worktree list` fails while that file is empty.
 */
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runGit } from "../src/git-run.ts";
import type { CardRepo } from "./card-repo.ts";

/** What git says of `half`, in the language it was tried in; the reason after it is whatever the system said last. */
export const HALF_THERE = /failed to read .*worktrees[/\\]half[/\\]commondir/;

/** Registers a detached worktree named `half` in `repo`, with its registration half there. */
export async function halfRegister(repo: CardRepo) {
  repo.git(repo.main, "worktree", "add", "-q", "--detach", join(repo.root, "half"));
  const registration = join(repo.main, ".git", "worktrees", "half");
  const file = join(registration, "commondir");
  const whole = await readFile(file, "utf8");
  await writeFile(file, "");
  return {
    /** The git making it writes the rest. */
    finish: () => writeFile(file, whole),
    /** The git taking it away has done so. */
    drop: () => rm(registration, { recursive: true, force: true }),
  };
}

/** The platform's git, which has `then` happen once a git has failed on the half registration; those failures. */
export function afterFirstFailure(then: () => Promise<void>) {
  const refused: string[] = [];
  const run: typeof runGit = async (command, dir, args, options) => {
    const r = await runGit(command, dir, args, options);
    if (r.code !== 0 && HALF_THERE.test(r.stderr) && refused.push(r.stderr) === 1) await then();
    return r;
  };
  return { run, refused };
}
