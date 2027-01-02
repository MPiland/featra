/**
 * The cards that decide whether a feature is finished (BUG-157): those Featra acts on, and each story or bug whose
 * worktree's folder, or the files in it, is missing. Featra can't read what such a one says now, so it counts as
 * unfinished and the refusal names the folder, unless git is certain that it ended (ADR 0016).
 */
import {
  CANCELLED,
  FEATURE_END_MESSAGES,
  isMerged,
  sameLocation,
  stageCategory,
  type Card,
  type CountedCard,
  type OwnerLocation,
} from "@featra/work-format";
import { featureBranchOf } from "./merge-settle.ts";
import { FolderWait } from "./merge-route.ts";
import { waitFor } from "./owned-card.ts";
import type { Scan } from "./work-scan.ts";

type Counted = Pick<Scan, "collected" | "resolution" | "shown" | "away">;

/** Whether `later` has each thing that happened to the card in `earlier`, in that order, and maybe more since. */
const follows = (later: Card, earlier: Card) =>
  earlier.history.every((e, i) => JSON.stringify(e) === JSON.stringify(later.history[i]));

/**
 * The copy that shows that `card`, as its missing folder's last commit has it, has ended: the commit itself cancelled it,
 * or where it merges into (its feature's branch, or the base) it is Done, and the card hasn't changed since. That goes by
 * the card alone: a later commit with only code isn't seen, as a squash merge leaves commits behind too (ADR 0016).
 */
function endedCopy(scan: Counted, card: Card): Card | null {
  if (card.status === CANCELLED) return card;
  const { copies, config } = scan.collected;
  const branch = featureBranchOf(scan, card);
  const into: OwnerLocation = branch === null ? { kind: "main" } : { kind: "feature", branch };
  const there = copies.find((c) => c.card?.id === card.id && sameLocation(c.location, into))?.card;
  const isDone = (c: Card) => stageCategory(c.status, config) === "done";
  if (!there || !isDone(there) || !follows(there, card)) return null;
  return isDone(card) || isMerged(there) ? there : null;
}

/** What story or bug `id` waits for before it counts again: its folder, in the words of the user and of an agent. */
function unreadItem(scan: Counted, id: string): FolderWait {
  const wait = waitFor(scan, id);
  const say = (why = "") => FEATURE_END_MESSAGES.cantRead(id, why).trim();
  return new FolderWait(say(wait?.message), say(wait?.forAgent));
}

/** The cards of `scan` to ask whether a feature is finished. Only for that: one that `waits` is never written. */
export function countedCards(scan: Counted | null | undefined): CountedCard[] {
  if (!scan) return [];
  const cards: CountedCard[] = scan.resolution.cards.map((c) => c.card);
  if (scan.shown === scan.resolution) return cards;
  const read = new Set(cards.map((c) => c.id));
  const missing = scan.shown.cards.flatMap(({ card }): CountedCard[] => {
    if (read.has(card.id) || (card.type !== "story" && card.type !== "bug")) return [];
    return [endedCopy(scan, card) ?? { ...card, waits: unreadItem(scan, card.id).message }];
  });
  return [...cards, ...missing];
}

/** What keeps feature `id` unfinished when a story or bug under it can't be read, to refuse with; null when all can. */
export function unreadUnder(scan: Counted | null, id: string): FolderWait | null {
  const item = countedCards(scan).find((c) => c.parent === id && c.waits !== undefined);
  return scan && item ? unreadItem(scan, item.id) : null;
}
