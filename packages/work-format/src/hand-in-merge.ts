/**
 * The hand-ins of a card's two copies as one (BUG-149), for `mergeCards`: a review that reached only the feature's card,
 * and changes handed in on the folder's since. A change waits in the result while no copy is done with it: one that
 * waited in both copies' last common card and no longer does in one was reviewed, dismissed or handed in anew there. One
 * handed in on the folder's card after that, and in a review that reached only the feature's, is told by its id there:
 * that copy counts more reviews of it than the folder's, which would have them all had it been handed in once more since.
 */
import type { StoredChange, StoredHandIn } from "./knowledge-card.ts";
import { canonical } from "./utils/canonical.ts";

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const has = (list: readonly StoredChange[], { id }: StoredChange) => list.some((c) => c.id === id);
const reviews = (hand: StoredHandIn, { id }: StoredChange) => (hand.reviewed ?? []).filter((r) => r === id).length;
const EMPTY: StoredHandIn = { written: [], pending: [], applied: [] };

/** `here`, the folder's hand-in, and `there`, the feature's, joined from `base`; null when both changed the same thing. */
export function joinHandIns(base: StoredHandIn = EMPTY, here: StoredHandIn, there: StoredHandIn): StoredHandIn | null {
  const mine = same(base.written, there.written);
  if (!mine && !same(base.written, here.written) && !same(here.written, there.written)) return null;
  const written = mine ? here.written : there.written;
  const applied = [...new Set([...there.applied, ...here.applied])];

  const left = (from: StoredHandIn, other: StoredHandIn) =>
    from.pending.filter(
      (c) => has(other.pending, c) || !(has(base.pending, c) || reviews(other, c) > reviews(from, c)),
    );
  const theirs = left(there, here);
  const ours = left(here, there);
  const reviewed = there.reviewed ?? here.reviewed;
  const pending = [...theirs, ...ours.filter((c) => !has(theirs, c))];
  if (theirs.length > 0 && ours.length > 0 && here.inbox !== there.inbox) return null;
  const { from, inbox } = ours.length > 0 ? here : there;
  return {
    written,
    pending,
    applied,
    ...(reviewed ? { reviewed } : {}),
    ...(from === undefined || pending.length === 0 ? {} : { from }),
    ...(inbox && pending.length > 0 ? { inbox } : {}),
  };
}

/** `after`, what a review of `before` leaves on the card of a story whose folder is still there, with what it was about. */
export const reviewedHandIn = (before: StoredHandIn, after: StoredHandIn): StoredHandIn => ({
  ...after,
  reviewed: [...(before.reviewed ?? []), ...before.pending.map((c) => c.id)],
});
