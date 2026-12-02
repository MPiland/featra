/**
 * Where a control's tooltip (`data-tip`, tooltip.css) goes, so it stays inside the window and the scroll container it
 * is drawn in (STORY-81 review S1): centred under the control when it fits, else lined up with the control's start or
 * end edge, whichever has the room, and above the control when there is no room below. The tooltip is at most
 * TIP_MAX_W wide (tooltip.css says the same) and is placed before it shows, on hover or keyboard focus.
 */

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface TipPlace {
  x: "center" | "start" | "end";
  y: "below" | "above";
}

/** The widest a tooltip gets, in CSS pixels: tooltip.css's `max-width: 20rem`. */
export const TIP_MAX_W = 320;
/** Room a tooltip needs below its control before it goes above instead: two lines and the gap. */
export const TIP_ROOM_H = 56;

/** Where the tooltip of a control at `anchor` goes, drawn inside `bounds`. */
export function tipPlace(anchor: Box, bounds: Box): TipPlace {
  const middle = (anchor.left + anchor.right) / 2;
  const half = TIP_MAX_W / 2;
  const fits = middle - half >= bounds.left && middle + half <= bounds.right;
  const roomAfter = bounds.right - anchor.left;
  const roomBefore = anchor.right - bounds.left;
  const x = fits ? "center" : roomAfter >= roomBefore ? "start" : "end";
  const below = bounds.bottom - anchor.bottom;
  const above = anchor.top - bounds.top;
  return { x, y: below < TIP_ROOM_H && above > below ? "above" : "below" };
}

/** The room a popover (the chat list's answer card, STORY-86) keeps from its anchor and the window's edges. */
export const POPOVER_GAP = 8;

/**
 * Where a popover of `size` goes beside `anchor`, drawn inside `bounds`: after the anchor when it fits there, else
 * before it, else as far in as the bounds allow; level with the anchor's top, moved up so its foot stays inside, but
 * never above the bounds' top. `POPOVER_GAP` apart from the anchor and the edges.
 */
export function popoverPlace(
  anchor: Box,
  size: { width: number; height: number },
  bounds: Box,
): { left: number; top: number } {
  const inside = {
    left: bounds.left + POPOVER_GAP,
    top: bounds.top + POPOVER_GAP,
    right: bounds.right - POPOVER_GAP,
    bottom: bounds.bottom - POPOVER_GAP,
  };
  const after = anchor.right + POPOVER_GAP;
  const before = anchor.left - POPOVER_GAP - size.width;
  const left =
    after + size.width <= inside.right
      ? after
      : before >= inside.left
        ? before
        : Math.max(inside.left, inside.right - size.width);
  const top = Math.max(inside.top, Math.min(anchor.top, inside.bottom - size.height));
  return { left, top };
}

const clips = (style: CSSStyleDeclaration) =>
  [style.overflow, style.overflowX, style.overflowY].some((o) => o !== "" && o !== "visible");

/** What `el` is drawn inside: the window, cut down by every scrolling or clipping container around it. */
export function tipBounds(el: Element): Box {
  const view = el.ownerDocument.defaultView;
  let box: Box = { left: 0, top: 0, right: view?.innerWidth ?? 0, bottom: view?.innerHeight ?? 0 };
  for (let up = el.parentElement; up; up = up.parentElement) {
    if (!view || !clips(view.getComputedStyle(up))) continue;
    const r = up.getBoundingClientRect();
    box = {
      left: Math.max(box.left, r.left),
      top: Math.max(box.top, r.top),
      right: Math.min(box.right, r.right),
      bottom: Math.min(box.bottom, r.bottom),
    };
  }
  return box;
}

/** A control whose author placed its tooltip (`.tip-above`, `.tip-end`) keeps that place. */
const placedByHand = (el: Element) => el.classList.contains("tip-above") || el.classList.contains("tip-end");

function place(event: Event): void {
  const el = event.target instanceof Element ? event.target.closest("[data-tip]") : null;
  if (!el || placedByHand(el)) return;
  const { x, y } = tipPlace(el.getBoundingClientRect(), tipBounds(el));
  if (x === "center") el.removeAttribute("data-tip-x");
  else el.setAttribute("data-tip-x", x);
  if (y === "below") el.removeAttribute("data-tip-y");
  else el.setAttribute("data-tip-y", y);
}

/** Places every tooltip in `doc` as it is about to show. Returns the undo. */
export function placeTips(doc: Document): () => void {
  doc.addEventListener("pointerover", place, true);
  doc.addEventListener("focusin", place, true);
  return () => {
    doc.removeEventListener("pointerover", place, true);
    doc.removeEventListener("focusin", place, true);
  };
}
