/** STORY-76: where an annotation chip's card opens, so the whole card stays in what the user can see. */
import { describe, expect, it } from "vitest";
import { cardPlace } from "../src/components/chat/chip-place.ts";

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
