/** `fs.watch` that remembers which watchers are still open: what the tests count to prove nothing is left watching. */
import { EventEmitter } from "node:events";
import { watch, type FSWatcher } from "node:fs";
import { rename } from "node:fs/promises";
import { basename, isAbsolute, sep } from "node:path";
import { setTimeout } from "node:timers/promises";
import type { WatchFolder } from "../src/work-watch.ts";

export function watchSpy(): { watchFolder: WatchFolder; open: Set<FSWatcher> } {
  const open = new Set<FSWatcher>();
  const watchFolder = ((path: string, options: object, listener: () => void) => {
    const w = watch(path, options, listener);
    open.add(w);
    const close = w.close.bind(w);
    w.close = () => {
      open.delete(w);
      close();
    };
    return w;
  }) as WatchFolder;
  return { watchFolder, open };
}

/** A file watcher that never fires: a change is heard by no event, as one the system reports late. */
export const silentWatch = (() =>
  Object.assign(new EventEmitter(), { close: () => {} }) as unknown as FSWatcher) as unknown as WatchFolder;

/** A watcher as Linux has it: it holds on to its folder, not to the path. */
interface Held {
  path: string;
  /** Starts watching the folder where it is now. */
  follow: () => void;
  leave: () => void;
  /** Says that the folder itself was moved or deleted. */
  tell: () => void;
}

const held = new Set<Held>();

/**
 * `fs.watch` as Linux has it, on any system (BUG-116). A watcher follows its folder when `linuxRename` moves it. Once the
 * folder is deleted it says so, by the folder's own name, and then nothing more, also when the folder is back. Windows
 * names the deleted folder by its absolute path, or gives an error. Linux has no recursive watcher, and Node's stand-in
 * goes deaf to a replaced file, so none may be asked for (BUG-119).
 */
export const linuxWatch = ((
  path: string,
  options: { recursive?: boolean },
  listener: (type: string, name: string | null) => void,
) => {
  if (options.recursive) throw new Error(`Not watched recursively on Linux: ${path}`);
  let real: FSWatcher | null = null;
  const own: Held = {
    path,
    follow: () => {
      const w = watch(own.path, options, (type, name) => {
        if (name && isAbsolute(name)) gone();
        else listener(type, name);
      });
      w.on("error", gone);
      real = w;
    },
    leave: () => {
      real?.close();
      real = null;
    },
    tell: () => listener("rename", basename(own.path)),
  };
  const gone = () => {
    if (!held.delete(own)) return;
    own.leave();
    own.tell();
  };
  own.follow();
  held.add(own);
  const close = () => {
    held.delete(own);
    own.leave();
  };
  return Object.assign(new EventEmitter(), { close }) as unknown as FSWatcher;
}) as unknown as WatchFolder;

/** Renames a folder as `mv` does on Linux: its watchers go with it. Windows refuses while something in it is watched. */
export async function linuxRename(from: string, to: string) {
  if (process.platform === "linux") return rename(from, to);
  const moved = [...held].filter((h) => h.path === from || h.path.startsWith(from + sep));
  for (const h of moved) h.leave();
  await renamePatiently(from, to);
  for (const h of moved) {
    if (h.path === from) h.tell();
    // Told of the move, Featra may have ended it.
    if (!held.has(h)) continue;
    h.path = to + h.path.slice(from.length);
    h.follow();
  }
}

/** A handle just closed may hold the folder for a moment more. */
async function renamePatiently(from: string, to: string, tries = 20): Promise<void> {
  try {
    await rename(from, to);
  } catch (err) {
    if (tries === 1) throw err;
    await setTimeout(100);
    await renamePatiently(from, to, tries - 1);
  }
}
