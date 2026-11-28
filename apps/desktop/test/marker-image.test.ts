/**
 * STORY-76: a sent screenshot's marker (marker-image.ts, ADR 0049), drawn as the page's overlay draws it (STORY-75's
 * `MARKER_LOOK`): the shot outlined, and its numbered badge on a clear band above it. Real pixels, read back.
 */
import { describe, expect, it } from "vitest";
import { MARKER_LOOK } from "@featra/client/annotate";
import { MARKER_BLUE, MARKER_WHITE, markBitmap, type Bitmap } from "../src/marker-image.ts";

const GREY = [0x80, 0x80, 0x80] as const;
/** A `width` × `height` shot, all grey and opaque. */
function shot(width: number, height: number): Bitmap {
  const data = Buffer.alloc(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([GREY[2], GREY[1], GREY[0], 255], i);
  return { width, height, data };
}
const at = (b: Bitmap, x: number, y: number) => {
  const i = (y * b.width + x) * 4;
  return { rgb: [b.data[i + 2], b.data[i + 1], b.data[i]], alpha: b.data[i + 3] };
};
const band = (scale: number) => (MARKER_LOOK.badge + 2) * scale;

describe("a sent screenshot's marker", () => {
  it("adds a clear band above the shot for the badge, and keeps the shot below it", () => {
    const marked = markBitmap(shot(200, 100), 3, 1);
    expect([marked.width, marked.height]).toEqual([200, 100 + band(1)]);
    expect(at(marked, 150, 5).alpha).toBe(0);
    expect(at(marked, 100, band(1) + 50).rgb).toEqual([...GREY]);
  });

  it("outlines the shot in the marker's blue, as wide as the page's outline", () => {
    const marked = markBitmap(shot(200, 100), 3, 1);
    const top = band(1);
    for (const [x, y] of [
      [0, top + 50],
      [MARKER_LOOK.outline - 1, top + 50],
      [199, top + 50],
      [100, top],
      [100, top + 99],
    ] as const)
      expect(at(marked, x, y).rgb).toEqual(MARKER_BLUE);
    expect(at(marked, MARKER_LOOK.outline, top + 50).rgb).toEqual([...GREY]);
  });

  it("draws the badge in blue with a white border, its number in white", () => {
    const marked = markBitmap(shot(200, 100), 1, 1);
    const mid = MARKER_LOOK.badge / 2;
    expect(at(marked, mid, 0).rgb).toEqual(MARKER_WHITE);
    expect(at(marked, mid, MARKER_LOOK.border + 1).rgb).toEqual(MARKER_BLUE);
    // The "1" glyph's stem runs down the badge's middle.
    const stem = [...Array(MARKER_LOOK.badge).keys()].filter(
      (y) => at(marked, mid - 1, y).rgb.join() === MARKER_WHITE.join(),
    );
    expect(stem.length).toBeGreaterThan(2 * MARKER_LOOK.border + 4);
  });

  it("widens the badge for a longer number, and the image when the shot is narrower than the badge", () => {
    const one = markBitmap(shot(10, 10), 1, 1);
    const many = markBitmap(shot(10, 10), 12345, 1);
    expect(one.width).toBe(MARKER_LOOK.badge);
    expect(many.width).toBeGreaterThan(one.width);
    expect(at(many, many.width - 1, 0).alpha).toBe(0);
    expect(at(many, many.width - MARKER_LOOK.badge / 2, MARKER_LOOK.badge / 2).alpha).toBe(255);
  });

  it("is drawn at the page's pixel ratio", () => {
    const marked = markBitmap(shot(400, 200), 7, 2);
    expect(marked.height).toBe(200 + band(2));
    expect(at(marked, 2 * MARKER_LOOK.outline - 1, band(2) + 100).rgb).toEqual(MARKER_BLUE);
    expect(at(marked, 2 * MARKER_LOOK.outline, band(2) + 100).rgb).toEqual([...GREY]);
  });
});
