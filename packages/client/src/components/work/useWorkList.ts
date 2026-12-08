import { useEffect, useState } from "react";
import type { WorkBridge, WorkUpdate } from "../../work-list.ts";

/** One server watch of a project's Work list, shared by everything that shows it: its listeners and its last update. */
interface Shared {
  listeners: Set<(update: WorkUpdate) => void>;
  last: WorkUpdate | null;
  stop: () => void;
}

const shared = new WeakMap<WorkBridge, Map<string, Shared>>();

/**
 * Listens to `dir`'s Work list over one watch per bridge and folder, however many listen (the list and the UAT view,
 * STORY-93): a later listener hears the last update at once, and the watch stops with the last listener.
 */
function listen(work: WorkBridge, dir: string, listener: (update: WorkUpdate) => void): () => void {
  let byDir = shared.get(work);
  if (!byDir) shared.set(work, (byDir = new Map()));
  const dirs = byDir;
  let entry = dirs.get(dir);
  if (!entry) {
    const fresh: Shared = { listeners: new Set([listener]), last: null, stop: () => {} };
    dirs.set(dir, fresh);
    fresh.stop = work.watch(dir, (update) => {
      fresh.last = update;
      for (const l of fresh.listeners) l(update);
    });
    entry = fresh;
  } else {
    entry.listeners.add(listener);
    if (entry.last) listener(entry.last);
  }
  const mine = entry;
  return () => {
    mine.listeners.delete(listener);
    if (mine.listeners.size > 0 || dirs.get(dir) !== mine) return;
    dirs.delete(dir);
    mine.stop();
  };
}

/** The live Work list of `dir`: null until the first answer, and when `dir` is null (nothing to watch). Watches while mounted; stops on unmount or a new dir. */
export function useWorkList(work: WorkBridge, dir: string | null): WorkUpdate | null {
  const [update, setUpdate] = useState<{ dir: string; update: WorkUpdate } | null>(null);
  useEffect(() => {
    if (dir === null) return undefined;
    let live = true;
    const stop = listen(work, dir, (u) => live && setUpdate({ dir, update: u }));
    return () => {
      live = false;
      stop();
    };
  }, [work, dir]);
  return update?.dir === dir ? update.update : null;
}
