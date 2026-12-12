/**
 * A temporary detached checkout of a commit, apart from the user's checkouts: where a feature's checks run (ADR 0037)
 * and where a feature nobody has checked out is served in the Browser pane (STORY-74, ADR 0047). Each lives in the
 * OS's temp folder under a prefix of its own, so ones a quit left behind are known by name and removed: a feature's
 * and a bug's checks' ones by one sweep when their project opens (ADR 0068), the preview's by its own.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { errorMessage } from "@featra/work-format";
import type { MergeGit } from "./merge-git.ts";
import { samePath } from "./same-path.ts";

/** The folders of checkouts this process made and hasn't removed: a sweep leaves them be. */
const live = new Set<string>();

/** A checkout: the repository it belongs to, and its folder. */
export interface TempCheckout {
  top: string;
  folder: string;
}

/** A detached worktree of `top` at `tip`, in a new folder named `prefix…`; why not when git refused. */
export async function checkoutAt(
  git: MergeGit,
  top: string,
  tip: string,
  prefix: string,
): Promise<{ ok: true; checkout: TempCheckout } | { ok: false; error: string }> {
  // Worktrees whose folder is gone (removed by hand, or by the OS) are forgotten first.
  await git.move(top, ["worktree", "prune"]);
  const folder = await mkdtemp(join(tmpdir(), prefix));
  live.add(folder);
  const added = await git.move(top, ["worktree", "add", "--detach", "--quiet", folder, tip]);
  if (added.code === 0) return { ok: true, checkout: { top, folder } };
  live.delete(folder);
  await rm(folder, { recursive: true, force: true }).catch(() => {});
  return { ok: false, error: added.stderr.trim() };
}

/** Removes a checkout: git's worktree, then whatever is left of its folder. */
export async function removeCheckout(git: MergeGit, checkout: TempCheckout | null): Promise<void> {
  if (!checkout) return;
  await git.removeFolder(checkout.top, checkout.folder);
  await rm(checkout.folder, { recursive: true, force: true }).catch(() => {});
  live.delete(checkout.folder);
}

/** The folders of `dir`'s repository's worktrees named `prefix…`, as `git worktree list` gives them. */
export async function checkoutsNamed(git: MergeGit, dir: string, prefix: string): Promise<string[]> {
  const listed = await git.git(dir, ["worktree", "list", "--porcelain"]);
  if (listed.code !== 0) return [];
  return listed.stdout
    .split(/\r?\n/)
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length).trim())
    .filter((folder) => basename(folder).startsWith(prefix));
}

/**
 * Removes, once per project, the checkouts named after one of `prefixes` that a quit left behind: those this process
 * made are in use, and stay. `idle` settles once every sweep started has.
 */
export function createCheckoutSweep(git: MergeGit, prefixes: readonly string[], log: (line: string) => void) {
  const sweeps = new Map<string, Promise<void>>();
  return {
    sweep(dirs: readonly string[]) {
      for (const dir of dirs) {
        if (sweeps.has(dir)) continue;
        const swept = (async () => {
          for (const prefix of prefixes) {
            for (const folder of await checkoutsNamed(git, dir, prefix)) {
              if (![...live].some((mine) => samePath(mine, folder))) await removeCheckout(git, { top: dir, folder });
            }
          }
        })().catch((err: unknown) => log(`Couldn't sweep check checkouts: ${errorMessage(err)}`));
        sweeps.set(dir, swept);
      }
    },
    idle: () => Promise.all(sweeps.values()).then(() => {}),
  };
}
