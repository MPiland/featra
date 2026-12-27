/**
 * A temporary detached checkout of a commit, apart from the user's checkouts: where a feature's checks run (ADR 0037)
 * and where a feature nobody has checked out is served in the Browser pane (STORY-74, ADR 0047). Each lives in the
 * OS's temp folder under a prefix of its own, so ones a quit left behind are known by name and removed when their
 * project opens (ADR 0068): the checks' ones by one sweep, the preview's by another of its own. Beside each is a file
 * naming the process that made it, so a sweep in one Featra leaves another's checkouts be (BUG-64).
 */
import { lstat, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { errorMessage } from "@featra/work-format";
import { failed } from "./git-run.ts";
import type { MergeGit } from "./merge-git.ts";
import { isGone } from "./nested-repos.ts";
import { samePath } from "./same-path.ts";
import { worktreeFolders } from "./worktree-remove.ts";

/** What the checkouts are named: a bug's checks' (ADR 0068), a feature's checks' (ADR 0037), a feature's preview's. */
export const BUG_CHECKS_PREFIX = "featra-bug-checks-";
export const FEATURE_CHECKS_PREFIX = "featra-feature-checks-";
export const PREVIEW_PREFIX = "featra-feature-preview-";
const PREFIXES = [BUG_CHECKS_PREFIX, FEATURE_CHECKS_PREFIX, PREVIEW_PREFIX];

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

/** Why a checkout couldn't be made: `error` as git or the system said it, and its `cause`. */
interface NoCheckout {
  ok: false;
  error: string;
  cause: unknown;
}

async function tryCheckout(
  git: MergeGit,
  top: string,
  tip: string,
  prefix: string,
): Promise<{ ok: true; checkout: TempCheckout } | NoCheckout> {
  await forgetGone(git, top);
  // By its real path, as git lists worktrees: a temp folder reached through a link (macOS's /var is /private/var)
  // would otherwise not be known as this process's own by a sweep, which would remove it in use.
  const folder = await realpath(await mkdtemp(join(tmpdir(), prefix)));
  live.add(folder);
  const unowned = await writeFile(ownerFileOf(folder), `${process.pid}\n`).then(
    () => null,
    (cause: unknown): NoCheckout => ({ ok: false, error: errorMessage(cause), cause }),
  );
  const add = async (): Promise<NoCheckout | null> => {
    const added = await git.move(top, ["worktree", "add", "--detach", "--quiet", folder, tip]);
    return added.code === 0
      ? null
      : { ok: false, error: added.stderr.trim(), cause: failed("git worktree add", added) };
  };
  const refused = unowned ?? (await add());
  if (!refused) return { ok: true, checkout: { top, folder } };
  live.delete(folder);
  await rm(folder, { recursive: true, force: true }).catch(() => {});
  await rm(ownerFileOf(folder), { force: true }).catch(() => {});
  return refused;
}

/** A detached worktree of `top` at `tip`, in a new folder named `prefix…`; throws why git or the system refused. */
export async function makeCheckout(git: MergeGit, top: string, tip: string, prefix: string): Promise<TempCheckout> {
  const made = await tryCheckout(git, top, tip, prefix);
  if (!made.ok) throw made.cause;
  return made.checkout;
}

/** As `makeCheckout`, but answers why not, in git's or the system's own words. */
export async function checkoutAt(
  git: MergeGit,
  top: string,
  tip: string,
  prefix: string,
): Promise<{ ok: true; checkout: TempCheckout } | { ok: false; error: string }> {
  const made = await tryCheckout(git, top, tip, prefix);
  return made.ok ? made : { ok: false, error: made.error };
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

/** The folders of `dir`'s repository's worktrees named after one of `prefixes`, as `git worktree list` gives them. */
async function checkoutsNamed(git: MergeGit, dir: string, prefixes: readonly string[]): Promise<string[]> {
  const listed = await git.git(dir, ["worktree", "list", "--porcelain"]);
  if (listed.code !== 0) return [];
  return worktreeFolders(listed.stdout).filter((folder) => prefixes.some((p) => basename(folder).startsWith(p)));
}

/**
 * Makes git forget Featra's own checkouts whose folder is gone (removed by hand, or by the OS). Never by `git worktree
 * prune`, which forgets every worktree whose folder isn't there: a user's may only be away, as on an unplugged drive,
 * and what was staged in it would go too (BUG-91).
 */
async function forgetGone(git: MergeGit, top: string): Promise<void> {
  for (const folder of await checkoutsNamed(git, top, PREFIXES)) {
    const gone = await lstat(folder).then(() => false, isGone);
    if (gone) await removeCheckout(git, { top, folder });
  }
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
          for (const folder of await checkoutsNamed(git, dir, prefixes)) {
            if ([...live].some((mine) => samePath(mine, folder))) continue;
            if (await abandoned(folder, Date.now())) await removeCheckout(git, { top: dir, folder });
          }
          for (const prefix of prefixes) await sweepOwnerFiles(prefix);
        })().catch((err: unknown) => log(`Couldn't sweep temporary checkouts: ${errorMessage(err)}`));
        sweeps.set(dir, swept);
      }
    },
    swept: (dir: string) => sweeps.get(dir) ?? Promise.resolve(),
    idle: () => Promise.all(sweeps.values()).then(() => {}),
  };
}
