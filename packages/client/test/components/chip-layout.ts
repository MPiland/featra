/**
 * STORY-76: a stand-in for the layout jsdom doesn't do, for where an annotation chip's card opens. Boxes are given by
 * their top and height; `layout` can be changed while a card is open, as a scroll or resize would change it. The
 * transcript's scroll is recorded, since jsdom keeps none.
 */
import { vi } from "vitest";

export interface Layout {
  /** The transcript's top and height, when the chip is in one. */
  log: [number, number];
  chipTop: number;
  cardHeight: number;
}

const rect = (top: number, height: number) => ({ top, bottom: top + height, height }) as DOMRect;

export function stubLayout(layout: Layout) {
  const scrolled: number[] = [];
  const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.getAttribute("role") === "log") return rect(...layout.log);
    if (this.classList.contains("annotation-chip-card")) return rect(0, layout.cardHeight);
    if (this.classList.contains("annotation-chip")) return rect(layout.chipTop, 24);
    return rect(0, 0);
  });
  const top = vi.spyOn(Element.prototype, "scrollTop", "set").mockImplementation(function (this: Element, to: number) {
    if (this.getAttribute("role") === "log") scrolled.push(to);
  });
  return {
    layout,
    /** Each scrollTop the transcript was given. */
    scrolled,
    restore: () => {
      spy.mockRestore();
      top.mockRestore();
    },
  };
}
