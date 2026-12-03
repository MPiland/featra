/**
 * STORY-84 (ADR 0058): an attached image larger than its agent takes, scaled down to fit on the user's machine. The
 * real shrinkImage, with a stand-in for Electron's codec; Claude's limits (2000 pixels a side, 3.75 MB) are checked just
 * under and just over, on each side and on the bytes.
 */
import { describe, expect, it } from "vitest";
import { CLAUDE_ATTACHMENTS } from "@featra/server/claude-input";
import { shrinkImage } from "../src/image-shrink.ts";
import { encodingOf, fakeImageCodec, pngOf } from "./fake-image-codec.ts";

const FIT = CLAUDE_ATTACHMENTS.image!;
const codec = fakeImageCodec();

describe("shrinkImage", () => {
  it("leaves an image within the side and the bytes as it is", () => {
    expect(FIT).toEqual({ maxSide: 2000, maxBytes: 3_750_000 });
    expect(shrinkImage(pngOf(2000, 2000), FIT, codec)).toBeNull();
    expect(shrinkImage(pngOf(1999, 10, FIT.maxBytes - 1), FIT, codec)).toBeNull();
    expect(shrinkImage(pngOf(10, 1999, FIT.maxBytes), FIT, codec)).toBeNull();
  });

  it("brings the longest side down to the limit, wide or tall, keeping its shape", () => {
    expect(encodingOf(shrinkImage(pngOf(2001, 10), FIT, codec)!)).toBe("png 2000x10");
    expect(encodingOf(shrinkImage(pngOf(10, 2001), FIT, codec)!)).toBe("png 10x2000");
    expect(encodingOf(shrinkImage(pngOf(4000, 3000), FIT, codec)!)).toBe("png 2000x1500");
    expect(encodingOf(shrinkImage(pngOf(3000, 6000), FIT, codec)!)).toBe("png 1000x2000");
  });

  it("re-encodes an image within the side but over the bytes, smaller", () => {
    const out = shrinkImage(pngOf(1500, 1500, FIT.maxBytes + 1), FIT, codec)!;
    expect(encodingOf(out)).toBe("png 1500x1500");
    expect(out.length).toBeLessThanOrEqual(FIT.maxBytes);
  });

  it("keeps it as a JPEG when a PNG of it is still too large", () => {
    const out = shrinkImage(pngOf(4000, 4000), FIT, codec)!;
    expect(encodingOf(out)).toBe("jpeg85 2000x2000");
    expect(out.length).toBeLessThanOrEqual(FIT.maxBytes);
  });

  it("scales it further until it fits the bytes too", () => {
    const heavy = fakeImageCodec({ png: 4, jpeg: () => 2 });
    const out = shrinkImage(pngOf(4000, 4000), FIT, heavy)!;
    expect(encodingOf(out)).toBe("jpeg85 1125x1125");
    expect(out.length).toBeLessThanOrEqual(FIT.maxBytes);
  });

  it("gives nothing for an image the codec can't read, or can't bring within the fit", () => {
    expect(shrinkImage(Buffer.from("not an image"), FIT, codec)).toBeNull();
    // Six steps down from 100 pixels a side, at 10 bytes a pixel, never comes within 1000 bytes.
    const tight = { maxSide: 100, maxBytes: 1000 };
    expect(shrinkImage(pngOf(400, 400), tight, fakeImageCodec({ png: 10, jpeg: () => 10 }))).toBeNull();
  });
});
