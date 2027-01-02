/**
 * What a Work watch watches and how it starts and ends its file watchers (ADR 0016): each working tree's `.featra`,
 * and git's refs, HEAD and worktree list. An event on a git target means the next scan asks git again. On Linux each
 * folder in a recursive target has a watcher of its own (BUG-119).
 */
import type { FSWatcher, watch } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, sep } from "node:path";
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
 * (BUG-6). Linux gives the folder's own name, once: that watcher hears nothing more after a deletion (BUG-116). An entry
 * made, moved or deleted that has its folder's name is taken for it too, which costs two scans.
 */
const isItself = (t: Target, type: string, name: string | null): boolean =>
  name !== null && (isAbsolute(name) || (!t.recursive && type === "rename" && name === basename(t.path)));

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

/**
 * How a recursive target is watched. `own`: by one watcher (Windows). `shared`: by one, but every watcher, also one that
 * isn't recursive, is on one stream. Starting or ending any restarts it, dropping the events it had not delivered yet
 * (Node's on macOS, FSEvents). A git event dropped so would leave the list on git's old answer (BUG-44, BUG-157).
 * `folders`: by a watcher for each folder in it. Linux has no recursive watcher: Node's holds on to each file, and hears
 * nothing more of one that was replaced, as git replaces a branch's at every commit and many programs a file they save
 * (BUG-119).
 */
export type Recursive = "own" | "shared" | "folders";

export const RECURSIVE: Recursive =
  process.platform === "darwin" ? "shared" : process.platform === "linux" ? "folders" : "own";

/** The folders in `folder`, at any depth when `deep`; none of one that can't be read. */
async function foldersIn(folder: string, deep: boolean): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => []);
  const own = entries.filter((e) => e.isDirectory()).map((e) => join(folder, e.name));
  return deep ? [...own, ...(await Promise.all(own.map((f) => foldersIn(f, true)))).flat()] : own;
}

/**
 * Recursive target `t` as a target for each folder in it. Where only some names count, they are in it or in a folder
 * directly in it. A folder made later is heard by its parent's watcher, and the scan that follows finds it.
 */
async function byFolder(t: Target): Promise<Target[]> {
  const { names, git } = t;
  const folders = await foldersIn(t.path, !names);
  return [{ ...t, recursive: false }, ...folders.map((path): Target => ({ path, recursive: false, names, git }))];
}

/** Those of `targets` whose folder is there, and for a working tree's that isn't, its parent, for that name only. */
async function watchable(targets: Target[], recursive: Recursive): Promise<Target[]> {
  const found = await Promise.all(
    targets.map(async (t) => {
      if (await isThere(t)) return t.recursive && recursive === "folders" ? byFolder(t) : [t];
      const parent: Target = { path: dirname(t.path), recursive: false, names: [basename(t.path)] };
      return t.root && (await isThere(parent)) ? [parent] : [];
    }),
  );
  return found.flat();
}

/** With its names: a missing folder's parent may be watched for another's return, or be a working tree itself. */
const keyOf = (t: Target) => [t.recursive ? "r" : "f", t.path, ...(t.names ?? [])].join("\0");
const pathOf = (key: string) => key.split("\0")[1] ?? "";

/** Starts and ends a watch's file watchers; `trigger` asks for a rescan. */
export function watchTargets<S extends WatchSet>(
  watchFolder: WatchFolder,
  trigger: (set: S) => void,
  recursive: Recursive,
) {
  const end = (set: S, key: string) => {
    set.watchers.get(key)?.close();
    set.watchers.delete(key);
  };
  /**
   * Starts a watcher on `t` unless one runs; whether it started. `stale` when what git said may predate it, so the
   * next scan asks git again: a git target's watcher heard nothing before it, and any where they share a stream
   * may have dropped a git event on the others.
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
        // What it holds was moved or swapped with it, which Linux doesn't tell the watchers of that (BUG-116).
        for (const k of set.watchers.keys()) if (pathOf(k).startsWith(t.path + sep)) end(set, k);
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
      if (stale && (t.git || recursive === "shared")) set.gitChanged = true;
      return true;
    } catch {
      // Not there (yet), or out of handles: the next scan tries again.
      return false;
    }
  };

  return {
    /**
     * Starts and ends watchers to match those of `targets` whose folder is there; whether a rescan must follow, as it
     * started one, or ended one on a shared stream. Once they match it does neither, so that can't go on. On Linux the
     * watcher of a deleted folder stays silent for good, also once the folder is back: it is ended here. The folder's
     * parent is watched meanwhile, so its return is heard and the scan that follows starts new ones (BUG-116).
     */
    rewatch: async (set: S, targets: Target[]): Promise<boolean> => {
      const wanted = new Map((await watchable(targets, recursive)).map((t) => [keyOf(t), t]));
      if (set.closed) return false;
      let changed = false;
      for (const key of set.watchers.keys()) {
        if (wanted.has(key)) continue;
        end(set, key);
        if (recursive === "shared") set.gitChanged = changed = true;
      }
      // What git said before a git watcher started may be out of date already: the next scan asks again.
      for (const t of wanted.values()) if (start(set, t, true)) changed = true;
      return changed;
    },
    /**
     * Git's watchers in `common`, started as soon as a scan knows the repository and before it reads git, so that read
     * can't predate them (BUG-44). A scan that reuses what git said earlier reads nothing after them: one started then
     * is `stale`, and a rescan that asks git follows.
     */
    watchGit: async (set: S, common: string, stale: boolean): Promise<void> => {
      const there = await watchable(gitTargets(common), recursive);
      if (set.closed) return;
      let started = false;
      for (const t of there) if (start(set, t, stale)) started = true;
      if (started && stale) trigger(set);
    },
  };
}
