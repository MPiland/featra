/**
 * What the UAT service reads of a project's scan (uat-service.ts): the features a Tester should start on, those ready to
 * test, and those a refused start may leave waiting on the user's Try again (BUG-66).
 */
import {
  atUat,
  evidenceState,
  isUatStuck,
  needsTester,
  uatOf,
  TESTER_ROLE,
  UAT_MESSAGES,
  uatStatusOf,
  type Card,
  type ChatSummary,
  type ProjectConfig,
  type ReadyItem,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { ownedIn } from "./card-actions.ts";
import { locationKey } from "./collect.ts";
import { countedCards, unreadUnder } from "./counted-cards.ts";
import { waitFor } from "./owned-card.ts";
import type { Scan } from "./work-scan.ts";

/** A rule on whether feature `card` may get a Tester now, as work-format's `needsTester` is. */
export type MayStart = (card: Card, cards: readonly Card[], config: ProjectConfig) => boolean;

/**
 * Why feature `id` in `scan` isn't at UAT, to refuse with: its folder is missing, or that of a story it still waits for
 * (BUG-157); else `said` of it.
 */
export function notAtUat(scan: Scan | null, id: string, said = UAT_MESSAGES.notWaiting): ApiError {
  const card = ownedIn(scan, id)?.owned.card;
  const open = card?.status === "active" && !evidenceState(card).accepted;
  return waitFor(scan, id) ?? (open ? unreadUnder(scan, id) : null) ?? new ApiError(said(id));
}

/** When feature `card`'s card last recorded a Tester's start, while it says one is `writing`; else null. */
export const writingSince = (card: Pick<Card, "history">): string | null =>
  uatStatusOf(card) === "writing" ? (card.history.findLast((e) => e.field === "uat")?.at ?? null) : null;

/**
 * Whether a Tester chat in `chats` is on feature `id` for the start its card recorded at `since`: one started then or
 * later, by UAT or from New chat. An older one is an earlier run's, still listed (PR #146 re-review).
 */
export const testerSince = (chats: readonly ChatSummary[], id: string, since: string): boolean =>
  chats.some((c) => c.role.id === TESTER_ROLE && c.card === id && Date.parse(c.startedAt) >= Date.parse(since));

/**
 * Whether a Tester may start on a feature (BUG-66): it needs one, or its card says one is writing while no Tester chat
 * is on it for that start (`hasTester`, asked only then), as when git refused to record that it didn't start, maybe
 * before a restart.
 */
export const startable =
  (hasTester: (card: Card) => boolean): MayStart =>
  (card, cards, config) =>
    needsTester(card, cards, config) ||
    (atUat(card, cards, config) && uatStatusOf(card) === "writing" && !hasTester(card));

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
 * One scan's UAT in a project: the features a Tester may start on, each with its checkout (`checkoutAt`) and, when its
 * card says `writing`, since when (`writingSince`), which starts only with no Tester chat on it for that start; those
 * ready to test; and those a refused start may leave waiting for Try again, as one that left those states needs none.
 */
export interface UatSeen {
  start: { id: string; at: string | null; since: string | null }[];
  ready: ReadyItem[];
  retryable: string[];
}

export function seenOf(dir: string, scan: Scan | null): UatSeen {
  if (!scan) return { start: [], ready: [], retryable: [] };
  const config = scan.collected.config;
  const cards = countedCards(scan);
  const features = cards.filter((c) => c.type === "feature");
  const mayStart = startable(() => false);
  return {
    retryable: features
      .filter((f) => mayStart(f, cards, config) || (atUat(f, cards, config) && isUatStuck(uatStatusOf(f))))
      .map((f) => f.id),
    start: features
      .filter((f) => mayStart(f, cards, config))
      .map((f) => ({ id: f.id, at: checkoutAt(scan, f.id), since: writingSince(f) })),
    ready: features.flatMap((f) => {
      const uat = uatOf(f, cards, config);
      if (uat?.status !== "ready" || uat.merge) return [];
      const since = f.history.findLast((e) => e.field === "uat")?.at ?? "";
      return [{ project: dir, feature: f.id, title: f.title, since }];
    }),
  };
}
