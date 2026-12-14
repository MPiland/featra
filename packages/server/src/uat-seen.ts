/**
 * What the UAT service reads of a project's scan (uat-service.ts): the features a Tester should start on, those ready to
 * test, and those a refused start may leave waiting on the user's Try again (BUG-66).
 */
import {
  atUat,
  isUatStuck,
  needsTester,
  uatOf,
  uatStatusOf,
  type Card,
  type ProjectConfig,
  type ReadyItem,
} from "@featra/work-format";
import { ownedIn } from "./card-actions.ts";
import { locationKey } from "./collect.ts";
import type { Scan } from "./work-scan.ts";

/** A rule on whether feature `card` may get a Tester now, as work-format's `needsTester` is. */
export type MayStart = (card: Card, cards: readonly Card[], config: ProjectConfig) => boolean;

/**
 * Whether a Tester may start on a feature (BUG-66): it needs one, or its card says one is writing while no Tester chat
 * is on it (`hasTester`), as when git refused to record that it didn't start, maybe before a restart.
 */
export const startable =
  (hasTester: boolean): MayStart =>
  (card, cards, config) =>
    needsTester(card, cards, config) || (!hasTester && atUat(card, cards, config) && uatStatusOf(card) === "writing");

/**
 * Where feature `id`'s card is checked out in `scan`, and the commit there: a start refused in that checkout isn't
 * tried again on its own until it changes (uat-stalled.ts). Null when no checkout has it: a start there commits by
 * plumbing, which leaves nothing to hear and so can't loop.
 */
export function checkoutAt(scan: Scan, id: string): string | null {
  const found = ownedIn(scan, id);
  if (!found?.root) return null;
  return `${found.root}\0${scan.collected.heads.get(locationKey(found.owned.owner)) ?? ""}`;
}

/**
 * One scan's UAT in a project: the features a Tester may start on, each with its checkout (`checkoutAt`) and whether
 * its card says `writing`, which starts only with no Tester chat on it; those ready to test; and those a refused start
 * may leave waiting for Try again, as one that left those states needs no Tester started again.
 */
export interface UatSeen {
  start: { id: string; at: string | null; writing: boolean }[];
  ready: ReadyItem[];
  retryable: string[];
}

export function seenOf(dir: string, scan: Scan | null): UatSeen {
  if (!scan) return { start: [], ready: [], retryable: [] };
  const config = scan.collected.config;
  const cards = scan.resolution.cards.map((c) => c.card);
  const features = cards.filter((c) => c.type === "feature");
  const mayStart = startable(false);
  return {
    retryable: features
      .filter((f) => mayStart(f, cards, config) || (atUat(f, cards, config) && isUatStuck(uatStatusOf(f))))
      .map((f) => f.id),
    start: features
      .filter((f) => mayStart(f, cards, config))
      .map((f) => ({ id: f.id, at: checkoutAt(scan, f.id), writing: uatStatusOf(f) === "writing" })),
    ready: features.flatMap((f) => {
      const uat = uatOf(f, cards, config);
      if (uat?.status !== "ready" || uat.merge) return [];
      const since = f.history.findLast((e) => e.field === "uat")?.at ?? "";
      return [{ project: dir, feature: f.id, title: f.title, since }];
    }),
  };
}
