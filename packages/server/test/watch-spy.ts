/** `fs.watch` that remembers which watchers are still open: what the tests count to prove nothing is left watching. */
import { EventEmitter } from "node:events";
import { watch, type FSWatcher } from "node:fs";
import { isAbsolute } from "node:path";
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

/**
 * `fs.watch` as Linux has it, on any system: once its folder is deleted, a watcher says nothing more and gives no error,
 * also when the folder is back (BUG-116). Windows names the deleted folder by its absolute path, or gives an error.
 */
export const linuxWatch = ((path: string, options: object, listener: (type: string, name: string | null) => void) => {
  const w = watch(path, options, (type, name) => {
    if (name && isAbsolute(name)) w.close();
    else listener(type, name);
  });
  w.on("error", () => w.close());
  return Object.assign(new EventEmitter(), { close: () => w.close() }) as unknown as FSWatcher;
}) as unknown as WatchFolder;
