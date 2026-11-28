/**
 * Draws an annotation's marker into its screenshot as Send saves it (STORY-76, ADR 0049): Electron decodes and encodes
 * the PNG, and `markBitmap` draws. A shot Electron can't read is saved as it was.
 */
import { nativeImage } from "electron";
import { SCREENSHOT_MAX_SIDE } from "@featra/work-format/attachments";
import { fitShot, markBitmap } from "./marker-image.ts";

/**
 * `png` with annotation `n`'s marker drawn in, at the page's pixel ratio `dpr`, scaled down first when the marked image
 * would pass `SCREENSHOT_MAX_SIDE`; `png` itself if it can't be read.
 */
export function markPng(png: Buffer, n: number, dpr: number): Buffer {
  const image = nativeImage.createFromBuffer(png);
  if (image.isEmpty()) return png;
  const size = image.getSize();
  const fit = fitShot(size, n, dpr, SCREENSHOT_MAX_SIDE);
  const shown =
    fit.width === size.width ? image : image.resize({ width: fit.width, height: fit.height, quality: "best" });
  const { width, height } = shown.getSize();
  const marked = markBitmap({ width, height, data: shown.toBitmap() }, n, fit.scale);
  return nativeImage.createFromBitmap(marked.data, { width: marked.width, height: marked.height }).toPNG();
}
