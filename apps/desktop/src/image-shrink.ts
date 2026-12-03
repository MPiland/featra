/**
 * An attached image too large for its agent to take as an image, scaled down to fit (STORY-84, ADR 0058): on the
 * user's machine, with the platform's own image codec (Electron's nativeImage in the app), so nothing is sent anywhere.
 * Its longest side comes down to the fit's; it is kept as a PNG when that is small enough, else as a JPEG, and scaled
 * further, a step at a time, until it fits the bytes too. An image the codec can't read stays as it is.
 */
import { fitsImage, scaledSize, type ImageFit } from "@featra/work-format/image-fit";

/** An image the codec read: its size in pixels, and how to scale and encode it. */
export interface DecodedImage {
  width: number;
  height: number;
  resize: (width: number, height: number) => DecodedImage;
  png: () => Buffer;
  jpeg: (quality: number) => Buffer;
}

/** The platform's image codec: reads an image's bytes, or null when it can't. */
export interface ImageCodec {
  decode: (bytes: Buffer) => DecodedImage | null;
}

/** How much smaller each further step makes the longest side, and how many steps are tried. */
const STEP = 0.75;
const STEPS = 6;
const JPEG_QUALITIES = [85, 70];

/** The image's bytes scaled down to `fit`; null when it fits as it is, or can't be read or brought within it. */
export function shrinkImage(bytes: Buffer, fit: ImageFit, codec: ImageCodec): Buffer | null {
  const image = codec.decode(bytes);
  if (!image || fitsImage({ width: image.width, height: image.height, bytes: bytes.length }, fit)) return null;
  let side = Math.min(fit.maxSide, Math.max(image.width, image.height));
  for (let step = 0; step < STEPS && side >= 1; step++) {
    const size = scaledSize(image.width, image.height, side);
    const scaled = image.resize(size.width, size.height);
    const encodings = [() => scaled.png(), ...JPEG_QUALITIES.map((q) => () => scaled.jpeg(q))];
    for (const encode of encodings) {
      const out = encode();
      if (out.length > 0 && out.length <= fit.maxBytes) return out;
    }
    side = Math.floor(side * STEP);
  }
  return null;
}
