/** Which side of its chip an annotation card opens on. */
export type CardPlace = "above" | "below";

/** The gap between the chip and its card, as annotation-chip.css draws it. */
const GAP = 4;

export interface Span {
  top: number;
  bottom: number;
}

/**
 * Where a chip's card opens (STORY-76): on the side it prefers while the whole card fits there inside `bounds` (what
 * the user can see of the chat), else on the other side if it fits there, else on whichever side has more room.
 */
export function cardPlace(chip: Span, height: number, bounds: Span, prefer: CardPlace): CardPlace {
  const room = { above: chip.top - GAP - bounds.top, below: bounds.bottom - chip.bottom - GAP };
  const other: CardPlace = prefer === "above" ? "below" : "above";
  if (height <= room[prefer]) return prefer;
  if (height <= room[other]) return other;
  return room[prefer] >= room[other] ? prefer : other;
}

/**
 * How far to scroll the thread so a card opened below its chip shows whole (STORY-76): the card never covers the
 * message it describes, which sits above the chip, and the scroll stops before the chip itself leaves the view.
 */
export function revealBelow(chip: Span, height: number, view: Span): number {
  // Whole pixels, rounded up: a scroll position is kept in whole pixels, and a fraction short would cut the card.
  const over = Math.ceil(chip.bottom + GAP + height - view.bottom);
  return Math.max(0, Math.min(over, Math.floor(chip.top - view.top)));
}

/** What the user can see of the chat around `el`: the window, cut to the transcript or other log it scrolls in. */
export function visibleSpan(el: Element): Span {
  const log = el.closest('[role="log"]')?.getBoundingClientRect();
  return {
    top: Math.max(0, log?.top ?? 0),
    bottom: Math.min(window.innerHeight, log?.bottom ?? window.innerHeight),
  };
}
