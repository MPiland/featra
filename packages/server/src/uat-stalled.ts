/**
 * The features whose Tester couldn't start because git refused the commit that records it (BUG-66): a hook, a locked
 * index or a merge in the checkout of the feature's branch. Kept in memory, as the Inbox shows them, until a start is
 * committed or the feature leaves UAT; a restart tries the start again on its own. Each keeps the checkout that
 * refused: the UAT service doesn't start the Tester on its own again there, as each refused try writes the card and puts
 * it back, which the watch hears as a change and would try again, without end. Another checkout, or none, is tried.
 */
import { toIso, type StalledItem } from "@featra/work-format";

const keyOf = (dir: string, id: string) => `${dir}\0${id}`;

export function createUatStalled(now: () => Date) {
  const items = new Map<string, { item: StalledItem; at: string | null }>();
  const listeners = new Set<(items: StalledItem[]) => void>();

  const all = (): StalledItem[] =>
    [...items.values()]
      .map((s) => s.item)
      .toSorted((a, b) => a.since.localeCompare(b.since) || a.feature.localeCompare(b.feature));
  const tell = () => {
    const list = all();
    for (const listener of listeners) listener(list);
  };
  const drop = (keep: (item: StalledItem) => boolean) => {
    let changed = false;
    for (const [key, { item }] of items) if (!keep(item) && items.delete(key)) changed = true;
    if (changed) tell();
  };

  return {
    has: (dir: string, id: string): boolean => items.has(keyOf(dir, id)),

    /** Whether feature `id`'s start was refused in checkout `at` (null: none had its branch), where it still is. */
    refusedAt: (dir: string, id: string, at: string | null): boolean => {
      const s = items.get(keyOf(dir, id));
      return s !== undefined && s.at === at;
    },

    /** Feature `id` of project `dir`, titled `title`, couldn't record its Tester's start in checkout `at`: `why`. */
    set(dir: string, id: string, title: string, why: string, at: string | null) {
      items.set(keyOf(dir, id), { item: { project: dir, feature: id, title, why, since: toIso(now()) }, at });
      tell();
    },

    /** A start on feature `id` was committed. */
    clear: (dir: string, id: string) => drop((i) => i.project !== dir || i.feature !== id),

    /** Keeps project `dir`'s items for the features in `atUat` only: those that left UAT need no Tester. */
    keep: (dir: string, atUat: readonly string[]) => drop((i) => i.project !== dir || atUat.includes(i.feature)),

    /** Project `dir` is no longer watched. */
    close: (dir: string) => drop((i) => i.project !== dir),

    /** The items now, and each change to `listener` until `stop`. */
    watch: (listener: (items: StalledItem[]) => void): { stalled: StalledItem[]; stop: () => void } => {
      listeners.add(listener);
      return { stalled: all(), stop: () => listeners.delete(listener) };
    },

    clearListeners: () => listeners.clear(),
  };
}

export type UatStalled = ReturnType<typeof createUatStalled>;
