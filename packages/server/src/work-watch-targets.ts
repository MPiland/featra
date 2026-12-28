/**
 * What a Work watch watches and how it starts and ends its file watchers (ADR 0016): each working tree's `.featra`,
 * and git's refs, HEAD and worktree list. An event on a git target means the next scan asks git again.
 */
import type { FSWatcher, watch } from "node:fs";
import { stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join } from "node:path";
import { FEATRA_DIR } from "@featra/work-format";
import { isGone } from "./nested-repos.ts";
import type { Scan } from "./work-scan.ts";

export interface Target {
  path: string;
  recursive: boolean;
  /** Only events for these file names count. */
  names?: readonly string[];
  /** Events for the folder's own entries count too: a worktree's folder added or removed (BUG-6). */
  children?: boolean;
  /** A working tree's own folder: while it isn't there, its parent is watched for its return (BUG-116). */
  root?: boolean;
  /** An event here means git's state changed, so the rescan asks git again. */
  git?: boolean;
}

/** `fs.watch`, or a stand-in for tests that drive a watcher's events and errors themselves. */
export type WatchFolder = typeof watch;

/** A watch's file watchers by target, and whether the next scan must ask git again. */
export interface WatchSet {
  watchers: Map<string, FSWatcher>;
  /** Nothing starts a watcher once the watch has ended. */
  closed: boolean;
  gitChanged: boolean;
}

/**
 * Whether a `type` event for `name` (relative to the target, or absolute for the target itself) counts. A child folder
 * counts when added or removed (a rename), not when only its times change: Windows reports git reading a worktree's
 * folder as a change to it (BUG-44).
 */
function counts(t: Target, type: string, name: string | null): boolean {
  // Node doesn't promise a name, and an event without one can't be ruled out (BUG-6).
  if (!t.names || !name) return true;
  if (t.names.includes(basename(name))) return true;
  return Boolean(t.children) && type === "rename" && !/[\\/]/.test(name);
}

/**
 * Whether the event is about the watched folder itself. Windows gives its absolute path, without end once it's deleted
 * (BUG-6). Linux gives a recursive watcher an empty name and any other the folder's own name, once: that watcher hears
 * nothing more after a deletion (BUG-116). An entry named as its folder is taken for it too, which costs one scan.
 */
const isItself = (t: Target, type: string, name: string | null): boolean =>
  name !== null &&
  (name === "" || isAbsolute(name) || (Boolean(t.root) && type === "rename" && name === basename(t.path)));

/** Git's refs, HEAD and worktree list in the common dir `common`. */
export const gitTargets = (common: string): Target[] => [
  // `worktrees` itself comes with the first worktree and goes with the last.
  { path: common, recursive: false, names: ["HEAD", "packed-refs", "worktrees"], git: true },
  { path: join(common, "refs", "heads"), recursive: true, git: true },
  { path: join(common, "worktrees"), recursive: true, names: ["HEAD", "gitdir"], children: true, git: true },
];

const cardsOf = (root: string): Target => ({ path: join(root, FEATRA_DIR), recursive: true });

/** Everything a watch on `dir` watches after `scan`. */
export function targetsOf(dir: string, scan: Scan | null): Target[] {
  // The opened folder itself, so a `.featra` made there (by init) starts the list.
  const targets: Target[] = [{ path: dir, recursive: false, names: [FEATRA_DIR], root: true }];
  if (!scan) return targets;
  const { top, common } = scan.collected.paths;
  for (const root of new Set([top, ...scan.collected.roots.values()])) {
    targets.push({ path: root, recursive: false, names: [FEATRA_DIR], root: true }, cardsOf(root));
  }
  targets.push(...gitTargets(common));
  return targets;
}

/** One that can't be read counts as there. Not a synchronous read: a network drive may take long to answer. */
const isThere = (t: Target) =>
  stat(t.path).then(
    () => true,
    (err: unknown) => !isGone(err),
  );

/** Those of `targets` whose folder is there, and for a working tree's that isn't, its parent, for that name only. */
async function watchable(targets: Target[]): Promise<Target[]> {
  const found = await Promise.all(
    targets.map(async (t) => {
      if (await isThere(t)) return t;
      const parent: Target = { path: dirname(t.path), recursive: false, names: [basename(t.path)] };
      return t.root && (await isThere(parent)) ? parent : null;
    }),
  );
  return found.filter((t) => t !== null);
}

/** With its names: a missing folder's parent may be watched for another's return, or be a working tree itself. */
const keyOf = (t: Target) => [t.recursive ? "r" : "f", t.path, ...(t.names ?? [])].join("|");

/**
 * Whether every recursive watcher shares one stream that starting another restarts, dropping the events it had not
 * delivered yet: Node's on macOS (FSEvents). A git event dropped so would leave the list on git's old answer (BUG-44).
 */
export const SHARED_RECURSIVE = process.platform === "darwin";

/**
 * Starts and ends a watch's file watchers; `trigger` asks for a rescan. `shared` when recursive watchers share one
 * stream (`SHARED_RECURSIVE`).
 */
export function watchTargets<S extends WatchSet>(watchFolder: WatchFolder, trigger: (set: S) => void, shared: boolean) {
  const end = (set: S, key: string) => {
    set.watchers.get(key)?.close();
    set.watchers.delete(key);
  };
  /**
   * Starts a watcher on `t` unless one runs; whether it started. `stale` when what git said may predate it, so the
   * next scan asks git again: a git target's watcher heard nothing before it, and a recursive one where recursive
   * watchers share a stream may have dropped a git event on the others.
   */
  const start = (set: S, t: Target, stale: boolean): boolean => {
    const key = keyOf(t);
    if (set.watchers.has(key)) return false;
    try {
      const gone = () => {
        w.close();
        // A closed watcher's late event or error must not drop the newer watcher under its key (BUG-6).
        if (set.watchers.get(key) !== w) return;
        end(set, key);
        // Swapped for another at once, a working tree's `.featra` was too, which Linux doesn't always tell (BUG-116).
        if (t.root) end(set, keyOf(cardsOf(t.path)));
        set.gitChanged = true;
        trigger(set);
      };
      const w = watchFolder(t.path, { recursive: t.recursive, persistent: false }, (type, name) => {
        if (isItself(t, type, name)) return gone();
        if (!counts(t, type, name)) return;
        if (t.git) set.gitChanged = true;
        trigger(set);
      });
      w.on("error", gone);
      set.watchers.set(key, w);
      if (stale && (t.git || (shared && t.recursive))) set.gitChanged = true;
      return true;
    } catch {
      // Not there (yet), or out of handles: the next scan tries again.
      return false;
    }
  };

  return {
    /**
     * Starts and ends watchers to match those of `targets` whose folder is there; whether it started any. On Linux the
     * watcher of a deleted folder stays silent for good, also once the folder is back: it is ended here. The folder's
     * parent is watched meanwhile, so its return is heard and the scan that follows starts new ones (BUG-116).
     */
    rewatch: async (set: S, targets: Target[]): Promise<boolean> => {
      const wanted = new Map((await watchable(targets)).map((t) => [keyOf(t), t]));
      if (set.closed) return false;
      for (const key of set.watchers.keys()) if (!wanted.has(key)) end(set, key);
      let started = false;
      // What git said before a git watcher started may be out of date already: the next scan asks again.
      for (const t of wanted.values()) if (start(set, t, true)) started = true;
      return started;
    },
    /**
     * Git's watchers in `common`, started as soon as a scan knows the repository and before it reads git, so that read
     * can't predate them (BUG-44). A scan that reuses what git said earlier reads nothing after them: one started then
     * is `stale`, and a rescan that asks git follows.
     */
    watchGit: async (set: S, common: string, stale: boolean): Promise<void> => {
      const there = await watchable(gitTargets(common));
      if (set.closed) return;
      let started = false;
      for (const t of there) if (start(set, t, stale)) started = true;
      if (started && stale) trigger(set);
    },
  };
}
