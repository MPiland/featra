/**
 * A stand-in for the platform's image codec (Electron's nativeImage), which tests can't load: it reads a PNG's size
 * from its header, and "encodes" an image as bytes that say how (`png 2000x1500`, `jpeg85 2000x1500`), padded to a
 * size that grows with its pixels, so a test can tell which encoding and size fit.
 */
import type { DecodedImage, ImageCodec } from "../src/image-shrink.ts";

/** Bytes per pixel of each encoding: a PNG is larger than a JPEG, and a lower quality smaller still. */
export interface FakeCosts {
  png: number;
  jpeg: (quality: number) => number;
}

const COSTS: FakeCosts = { png: 1, jpeg: (q) => q / 200 };

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A PNG's header of `width` × `height`, padded to `bytes` in all. */
export function pngOf(width: number, height: number, bytes = 33): Buffer {
  const head = Buffer.alloc(Math.max(bytes, 33));
  SIGNATURE.copy(head, 0);
  head.writeUInt32BE(13, 8);
  head.write("IHDR", 12, "latin1");
  head.writeUInt32BE(width, 16);
  head.writeUInt32BE(height, 20);
  return head;
}

const encoded = (label: string, size: number) => {
  const out = Buffer.alloc(Math.max(Math.ceil(size), label.length));
  out.write(label, 0, "latin1");
  return out;
};

/** What an encoding the fake made says it is: `png 2000x1500` or `jpeg85 2000x1500`. */
export const encodingOf = (bytes: Buffer) => /^[a-z0-9]+ \d+x\d+/.exec(bytes.toString("latin1", 0, 40))?.[0] ?? null;

function image(width: number, height: number, costs: FakeCosts): DecodedImage {
  return {
    width,
    height,
    resize: (w, h) => image(w, h, costs),
    png: () => encoded(`png ${width}x${height}`, width * height * costs.png),
    jpeg: (q) => encoded(`jpeg${q} ${width}x${height}`, width * height * costs.jpeg(q)),
  };
}

export function fakeImageCodec(costs: FakeCosts = COSTS): ImageCodec {
  return {
    decode: (bytes) =>
      bytes.length >= 24 && bytes.subarray(0, 8).equals(SIGNATURE)
        ? image(bytes.readUInt32BE(16), bytes.readUInt32BE(20), costs)
        : null,
  };
}
