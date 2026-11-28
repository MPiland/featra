/** STORY-76: where an annotation chip's card opens, so the whole card stays in what the user can see. */
import { describe, expect, it } from "vitest";
import { cardPlace, revealBelow } from "../src/components/chat/chip-place.ts";
import { thumbFit } from "../src/components/chat/Thumb.tsx";

const chip = (top: number) => ({ top, bottom: top + 24 });
const bounds = { top: 0, bottom: 600 };

describe("cardPlace", () => {
  it("keeps the side it prefers while the card fits there", () => {
    expect(cardPlace(chip(100), 200, bounds, "below")).toBe("below");
    expect(cardPlace(chip(400), 200, bounds, "above")).toBe("above");
  });

  it("flips to the other side when the card would run past its edge and fits there", () => {
    expect(cardPlace(chip(500), 200, bounds, "below")).toBe("above");
    expect(cardPlace(chip(50), 200, bounds, "above")).toBe("below");
  });

  it("fits exactly at the edge, with the gap", () => {
    expect(cardPlace(chip(300), 600 - 324 - 4, bounds, "below")).toBe("below");
    expect(cardPlace(chip(300), 600 - 324 - 3, bounds, "below")).toBe("above");
  });

  it("takes the side with more room when it fits on neither", () => {
    expect(cardPlace(chip(100), 700, bounds, "above")).toBe("below");
    expect(cardPlace(chip(450), 700, bounds, "below")).toBe("above");
  });
});

/** Whether two spans share any row. */
const overlap = (a: { top: number; bottom: number }, b: { top: number; bottom: number }) =>
  a.top < b.bottom && b.top < a.bottom;

describe("revealBelow, the thread's card", () => {
  // A sent message's bubble and screenshots, then its chip under them, near the foot of a 600 px thread.
  const message = { top: 400, bottom: 552 };
  const at = chip(556);

  it("scrolls the thread just enough that the card below the chip shows whole, clear of the message", () => {
    const scroll = revealBelow(at, 200, bounds);
    expect(scroll).toBe(556 + 24 + 4 + 200 - 600);
    const card = { top: at.bottom + 4 - scroll, bottom: at.bottom + 4 + 200 - scroll };
    expect(card.bottom).toBeLessThanOrEqual(bounds.bottom);
    expect(overlap(card, { top: message.top - scroll, bottom: message.bottom - scroll })).toBe(false);
  });

  it("scrolls nothing while the card fits below the chip", () => {
    expect(revealBelow(chip(100), 200, bounds)).toBe(0);
  });

  it("scrolls whole pixels, rounded up, so a fraction short never cuts the card", () => {
    expect(revealBelow({ top: 556.5, bottom: 580.5 }, 200, bounds)).toBe(185);
  });

  it("never scrolls the chip itself out of view", () => {
    expect(revealBelow(chip(556), 900, bounds)).toBe(556);
  });
});

describe("thumbFit, a screenshot's thumbnail", () => {
  const box = { width: 64, height: 44 };

  it("fills the box from the screenshot's top left when either side is larger, so its start reads at size", () => {
    expect(thumbFit({ width: 900, height: 60 }, box)).toBe("cover");
    expect(thumbFit({ width: 40, height: 300 }, box)).toBe("cover");
  });

  it("shows the whole screenshot when it is smaller than the box", () => {
    expect(thumbFit({ width: 60, height: 40 }, box)).toBe("contain");
    expect(thumbFit({ width: 64, height: 44 }, box)).toBe("contain");
  });
});
