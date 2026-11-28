/** Which side of its chip an annotation card opens on. */
export type CardPlace = "above" | "below";

/** The gap between the chip and its card, as annotation-chip.css draws it. */
const GAP = 4;

interface Span {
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

/** What the user can see of the chat around `el`: the window, cut to the transcript or other log it scrolls in. */
export function visibleSpan(el: Element): Span {
  const log = el.closest('[role="log"]')?.getBoundingClientRect();
  return {
    top: Math.max(0, log?.top ?? 0),
    bottom: Math.min(window.innerHeight, log?.bottom ?? window.innerHeight),
  };
}
