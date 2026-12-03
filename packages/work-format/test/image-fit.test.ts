/**
 * STORY-84 (ADR 0058): whether an attached image fits what its agent takes as an image, and the size a larger one is
 * scaled down to. Limits are checked just under, at and just over, on each side and on its bytes.
 */
import { describe, expect, it } from "vitest";
import { fitsImage, normalizeImageFit, scaledSize } from "../src/image-fit.ts";

const FIT = { maxSide: 2000, maxBytes: 3_750_000 };

describe("fitsImage: an image that goes as it is", () => {
  it("fits up to the longest side, on either side, and not a pixel past it", () => {
    expect(fitsImage({ width: 1999, height: 1999, bytes: 1 }, FIT)).toBe(true);
    expect(fitsImage({ width: 2000, height: 2000, bytes: 1 }, FIT)).toBe(true);
    expect(fitsImage({ width: 2001, height: 10, bytes: 1 }, FIT)).toBe(false);
    expect(fitsImage({ width: 10, height: 2001, bytes: 1 }, FIT)).toBe(false);
    expect(fitsImage({ width: 2001, height: 2001, bytes: 1 }, FIT)).toBe(false);
  });

  it("fits up to the most bytes, and not a byte past it", () => {
    expect(fitsImage({ width: 10, height: 10, bytes: FIT.maxBytes - 1 }, FIT)).toBe(true);
    expect(fitsImage({ width: 10, height: 10, bytes: FIT.maxBytes }, FIT)).toBe(true);
    expect(fitsImage({ width: 10, height: 10, bytes: FIT.maxBytes + 1 }, FIT)).toBe(false);
  });
});

describe("scaledSize: a larger image scaled down to fit, its shape kept", () => {
  it("leaves an image within the side as it is", () => {
    expect(scaledSize(1999, 400, 2000)).toEqual({ width: 1999, height: 400 });
    expect(scaledSize(2000, 2000, 2000)).toEqual({ width: 2000, height: 2000 });
  });

  it("brings the longest side down to the limit, wide or tall, the other side in proportion", () => {
    expect(scaledSize(2001, 1000, 2000)).toEqual({ width: 2000, height: 1000 });
    expect(scaledSize(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 });
    expect(scaledSize(3000, 6000, 2000)).toEqual({ width: 1000, height: 2000 });
    expect(scaledSize(4000, 4000, 2000)).toEqual({ width: 2000, height: 2000 });
  });

  it("keeps a sliver at least a pixel wide", () => {
    expect(scaledSize(100_000, 1, 2000)).toEqual({ width: 2000, height: 1 });
    expect(scaledSize(1, 100_000, 2000)).toEqual({ width: 1, height: 2000 });
  });
});

describe("normalizeImageFit: a fit from the window, untrusted", () => {
  it("takes whole positive sizes only", () => {
    expect(normalizeImageFit(FIT)).toEqual(FIT);
    expect(normalizeImageFit({ maxSide: 2000.5, maxBytes: 1 })).toBeNull();
    expect(normalizeImageFit({ maxSide: 2000, maxBytes: -1 })).toBeNull();
    expect(normalizeImageFit({ maxSide: "2000", maxBytes: 1 })).toBeNull();
    expect(normalizeImageFit(null)).toBeNull();
  });
});
