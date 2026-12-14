/**
 * The features whose Tester couldn't start because git refused the commit that records it (BUG-66): a hook, a locked
 * index or a merge in the checkout of the feature's branch. Kept in memory, as the Inbox shows them, until a start is
 * committed, the Tester saves or the feature leaves the states a refusal leaves; a restart tries the start again on its
 * own. Each keeps the checkout that refused and its commit: the UAT service doesn't start the Tester on its own again
 * there, as each refused try writes the card and puts it back, which the watch hears as a change and would try again,
 * without end. A new commit there, another checkout or none is tried.
 */
import { errorMessage, stalledReason, toIso, UAT_COPY, type Card, type StalledItem } from "@featra/work-format";
import { CommitRefused } from "./feature-look.ts";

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

    /**
     * Whether feature `id`'s start was refused at checkout and commit `at` (uat-seen.ts `checkoutAt`), where it still
     * is. Never with no checkout: a start there commits by plumbing, which leaves nothing to hear.
     */
    refusedAt: (dir: string, id: string, at: string | null): boolean =>
      at !== null && items.get(keyOf(dir, id))?.at === at,

    /**
     * Feature `card` of project `dir` couldn't record its Tester's start in checkout `at`, as `err` says: git's reason
     * when git refused (`CommitRefused`), else the error's message.
     */
    set(dir: string, card: Pick<Card, "id" | "title">, err: unknown, at: string | null) {
      const why = stalledReason(err instanceof CommitRefused ? err.said : errorMessage(err)) || UAT_COPY.noReason;
      const item = { project: dir, feature: card.id, title: card.title, why, since: toIso(now()) };
      items.set(keyOf(dir, card.id), { item, at });
      tell();
    },

    /** A start on feature `id` was committed. */
    clear: (dir: string, id: string) => drop((i) => i.project !== dir || i.feature !== id),

    /** Keeps project `dir`'s items for the features in `retryable` only (uat-seen.ts): the others need no Tester. */
    keep: (dir: string, retryable: readonly string[]) =>
      drop((i) => i.project !== dir || retryable.includes(i.feature)),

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
