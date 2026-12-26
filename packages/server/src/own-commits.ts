/**
 * Featra's own commits, heard by the Work list's watches (BUG-61, ADR 0066). A commit Featra publishes onto a branch
 * nobody has checked out moves only a ref, which a file watcher can hear late (macOS) or not at all, and a rescan
 * reuses git's last answer until one hears it (ADR 0016): a writer reading the card again right after would see the old
 * copy and be refused as "moved". So every git Featra runs that moves a branch, a worktree or what the scan reads of
 * the remote goes through `moveRefs`, which says here that it moved, and every watch of that repository reads git again
 * and tells its listeners. It is the process's one channel because the writers and the watches are made apart; the
 * repository's shared git folder is what they both know it by.
 */
import { resolve } from "node:path";
import { errorMessage } from "@featra/work-format";
import { withoutHousekeeping } from "./git-housekeeping.ts";
import { failed, failedRun, LOCK_WAITS, runPatiently, saysBusyIn, type Run } from "./git-run.ts";

/**
 * Hears the shared git folder (`common`) of a repository Featra just moved something in; `null` when Featra couldn't
 * tell which, with `why`: then every repository is to be read again.
 */
export type OwnCommitListener = (common: string | null, why?: string) => void;

/** Runs `git <args>` in a folder, as the caller runs git (its command, its fake in tests). */
export type RunGit = (dir: string, args: string[]) => Promise<Run>;

const listeners = new Set<OwnCommitListener>();

/** Calls `listener` after each move Featra makes, until the returned stop. */
export function onOwnCommit(listener: OwnCommitListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Featra moved something in the repository whose shared git folder is `common` (`null`: one it couldn't tell, for
 * `why`): every listener hears it, now. It never throws: one listener failing doesn't keep the others from hearing it,
 * and then every listener hears that any repository may have moved.
 */
export function ownCommit(common: string | null, why?: string): void {
  const key = common === null ? null : resolve(common);
  let failure: string | null = null;
  for (const listener of listeners) {
    try {
      listener(key, why);
    } catch (err) {
      failure ??= errorMessage(err);
    }
  }
  if (failure !== null && key !== null) ownCommit(null, `a watch couldn't hear it: ${failure}`);
}

/**
 * Runs `git <args>` in `dir` through `run`: a git that moves one of the repository's branches or worktrees (a commit,
 * an `update-ref`, a fast-forward, a branch or worktree made or removed, a `worktree prune`) or what the scan reads of
 * the remote (a fetch). Once it succeeds, every watch of the repository hears it before this returns; when git can't
 * say which repository that is, every watch does. What it returns is git's own result, whatever the telling did.
 * It also turns off the housekeeping git starts after a fetch, commit or merge, so nobody waits for a gc (BUG-75), and
 * waits, after each of `waits`, while another git holds a lock it needs (BUG-34). `run` must not wait itself.
 * A caller that knows the shared git folder says it as `known`, which saves the git that asks (BUG-99).
 */
export async function moveRefs(
  run: RunGit,
  dir: string,
  args: string[],
  waits: readonly number[] = LOCK_WAITS,
  known?: string,
): Promise<Run> {
  // Git's housekeeping after a fetch, commit or merge isn't waited for (BUG-75).
  const moved = await runPatiently(run, dir, withoutHousekeeping(args), waits);
  if (moved.code !== 0) return moved;
  if (known !== undefined) {
    ownCommit(known);
    return moved;
  }
  try {
    const common = await run(dir, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
    if (common.code !== 0) throw failed("git rev-parse", common);
    ownCommit(common.stdout.trim());
  } catch (err) {
    ownCommit(null, errorMessage(err));
  }
  return moved;
}

/** Like `moveRefs`, and throws when git fails, saying which git command it was, or that git is busy (BUG-34). */
export async function mustMove(run: RunGit, dir: string, args: string[], waits?: readonly number[]): Promise<Run> {
  const r = await moveRefs(run, dir, args, waits);
  if (r.code !== 0) throw failedRun(args, r, await saysBusyIn(dir, args, r));
  return r;
}
