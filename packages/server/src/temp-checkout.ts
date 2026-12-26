/**
 * A temporary detached checkout of a commit, apart from the user's checkouts: where a feature's checks run (ADR 0037)
 * and where a feature nobody has checked out is served in the Browser pane (STORY-74, ADR 0047). Each lives in the
 * OS's temp folder under a prefix of its own, so ones a quit left behind are known by name and removed when their
 * project opens (ADR 0068): the checks' ones by one sweep, the preview's by another of its own. Beside each is a file
 * naming the process that made it, so a sweep in one Featra leaves another's checkouts be (BUG-64).
 */
import { mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { errorMessage } from "@featra/work-format";
import type { MergeGit } from "./merge-git.ts";
import { samePath } from "./same-path.ts";
import { worktreeFolders } from "./worktree-remove.ts";

/** The folders of checkouts this process made and hasn't removed: a sweep leaves them be. */
const live = new Set<string>();

/**
 * How old a checkout must be before a sweep takes it as left behind whatever its owner file says: well past any
 * check run (their commands time out long before), and past a process id used again by another program.
 */
export const ABANDONED_MS = 24 * 60 * 60 * 1000;

/** The file beside checkout `folder` that names the process that made it. */
export const ownerFileOf = (folder: string) => `${folder}.owner`;

/** Whether process `pid` is running: one this user can't signal (EPERM) is. */
function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err instanceof Error && "code" in err && err.code === "EPERM";
  }
}

/**
 * Whether checkout `folder` was left behind: older than `ABANDONED_MS`, or made by a process that has ended (or by
 * this one, which no longer uses it). One with no owner file (an older Featra's, or one being made) goes on age alone.
 */
async function abandoned(folder: string, now: number): Promise<boolean> {
  const made = await stat(folder).catch(() => null);
  if (!made || now - made.mtimeMs > ABANDONED_MS) return true;
  const owner = Number((await readFile(ownerFileOf(folder), "utf8").catch(() => "")).trim());
  if (!Number.isInteger(owner) || owner <= 0) return false;
  return owner === process.pid || !running(owner);
}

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
  // By its real path, as git lists worktrees: a temp folder reached through a link (macOS's /var is /private/var)
  // would otherwise not be known as this process's own by a sweep, which would remove it in use.
  const folder = await realpath(await mkdtemp(join(tmpdir(), prefix)));
  live.add(folder);
  const owned = await writeFile(ownerFileOf(folder), `${process.pid}\n`).then(
    () => null,
    (err: unknown) => errorMessage(err),
  );
  const added = owned === null ? await git.move(top, ["worktree", "add", "--detach", "--quiet", folder, tip]) : null;
  if (added?.code === 0) return { ok: true, checkout: { top, folder } };
  live.delete(folder);
  await rm(folder, { recursive: true, force: true }).catch(() => {});
  await rm(ownerFileOf(folder), { force: true }).catch(() => {});
  return { ok: false, error: owned ?? added?.stderr.trim() ?? "" };
}

/** Removes the owner files named `prefix…` in the temp folder whose checkout is gone (removed by hand, or by the OS). */
async function sweepOwnerFiles(prefix: string): Promise<void> {
  const names = await readdir(tmpdir()).catch(() => []);
  for (const name of names) {
    if (!name.startsWith(prefix) || !name.endsWith(".owner")) continue;
    const owner = join(tmpdir(), name);
    const folder = owner.slice(0, -".owner".length);
    if (!(await stat(folder).catch(() => null))) await rm(owner, { force: true }).catch(() => {});
  }
}

/** Removes a checkout: git's worktree, then whatever is left of its folder. */
export async function removeCheckout(git: MergeGit, checkout: TempCheckout | null): Promise<void> {
  if (!checkout) return;
  // Featra's own, in the temp folder: only the project's commands write there, and nobody works in it (BUG-93).
  await git.removeFolder(checkout.top, checkout.folder, { mayLose: "any" });
  await rm(checkout.folder, { recursive: true, force: true }).catch(() => {});
  await rm(ownerFileOf(checkout.folder), { force: true }).catch(() => {});
  live.delete(checkout.folder);
}

/** The folders of `dir`'s repository's worktrees named `prefix…`, as `git worktree list` gives them. */
async function checkoutsNamed(git: MergeGit, dir: string, prefix: string): Promise<string[]> {
  const listed = await git.git(dir, ["worktree", "list", "--porcelain"]);
  if (listed.code !== 0) return [];
  return worktreeFolders(listed.stdout).filter((folder) => basename(folder).startsWith(prefix));
}

/**
 * Removes, once per project, the checkouts named after one of `prefixes` that a quit left behind: those this process
 * made are in use, and stay, as do another running Featra's (`abandoned`). `swept` settles once a project's sweep
 * has, and `idle` once every sweep started has.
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
              if ([...live].some((mine) => samePath(mine, folder))) continue;
              if (await abandoned(folder, Date.now())) await removeCheckout(git, { top: dir, folder });
            }
            await sweepOwnerFiles(prefix);
          }
        })().catch((err: unknown) => log(`Couldn't sweep temporary checkouts: ${errorMessage(err)}`));
        sweeps.set(dir, swept);
      }
    },
    swept: (dir: string) => sweeps.get(dir) ?? Promise.resolve(),
    idle: () => Promise.all(sweeps.values()).then(() => {}),
  };
}
