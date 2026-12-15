/**
 * Git's own housekeeping, kept out of the git the user waits on (BUG-75). After a fetch, pull, commit, merge, rebase,
 * cherry-pick or am, git starts `git maintenance run --auto --detach` (git 2.29 and later; `git gc --auto` before). On
 * Windows it can't detach, so the command waits for it, and a repository whose gc is due makes a merge or a commit wait
 * for a whole gc. Featra turns it off for its own runs of those commands; the user's own git still runs it. Every such
 * run goes through `moveRefs` (own-commits.ts, guarded by own-commits-sites.test.ts), which applies this.
 */

/** The git commands that start the housekeeping once they end. */
const HOUSEKEEPING = new Set(["fetch", "pull", "commit", "merge", "rebase", "cherry-pick", "am"]);

/**
 * Config that turns it off for one git run: `maintenance.auto` on git 2.29 and later, `gc.auto` on older git, which ran
 * `git gc --auto` itself. A git that doesn't know a key ignores it.
 */
export const NO_HOUSEKEEPING: readonly string[] = ["-c", "maintenance.auto=false", "-c", "gc.auto=0"];

/** `args` with git's housekeeping turned off when its command (after any `-C <dir>`) starts it; else `args` as given. */
export function withoutHousekeeping(args: string[]): string[] {
  let at = 0;
  while (args[at] === "-C") at += 2;
  return HOUSEKEEPING.has(args[at] ?? "") ? [...NO_HOUSEKEEPING, ...args] : args;
}
