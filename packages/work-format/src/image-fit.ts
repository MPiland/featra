/**
 * Attached images too large for an agent to take as images, scaled down to fit (STORY-84, ADR 0058). A provider says
 * the most an image may be (`ImageFit`, in its `AttachmentRules`); the desktop saves a copy of a larger one scaled to
 * fit, beside the original in a folder of its own, and the message sends the copy while the thread shows the original.
 * Done on the user's machine: nothing is sent anywhere to scale it.
 */
import { isRecord } from "./utils/guards.ts";

/** The most an image may be for an agent to take it as an image: its longest side in pixels, and its bytes as saved. */
export interface ImageFit {
  maxSide: number;
  maxBytes: number;
}

/** The folder, beside an attached image, that holds its scaled copy, under the image's own name. */
export const SCALED_DIR = "scaled";

/** Whether an image `width` by `height`, of `bytes`, fits as it is. */
export const fitsImage = (image: { width: number; height: number; bytes: number }, fit: ImageFit) =>
  Math.max(image.width, image.height) <= fit.maxSide && image.bytes <= fit.maxBytes;

/** An image's size scaled down, keeping its shape, so its longest side is at most `maxSide`; as it is if it already is. */
export function scaledSize(width: number, height: number, maxSide: number): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxSide) return { width, height };
  const short = (side: number) => Math.max(1, Math.min(maxSide, Math.round((side * maxSide) / longest)));
  return width >= height ? { width: maxSide, height: short(height) } : { width: short(width), height: maxSide };
}

const isCount = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;

/** A fit read from the window or the socket, or null. */
export function normalizeImageFit(raw: unknown): ImageFit | null {
  if (!isRecord(raw)) return null;
  const { maxSide, maxBytes } = raw;
  return isCount(maxSide) && isCount(maxBytes) ? { maxSide, maxBytes } : null;
}
