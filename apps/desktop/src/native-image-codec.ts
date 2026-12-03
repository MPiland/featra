import { nativeImage, type NativeImage } from "electron";
import type { DecodedImage, ImageCodec } from "./image-shrink.ts";

const decoded = (image: NativeImage): DecodedImage => {
  const { width, height } = image.getSize();
  return {
    width,
    height,
    resize: (w, h) => decoded(image.resize({ width: w, height: h, quality: "good" })),
    png: () => image.toPNG(),
    jpeg: (quality) => image.toJPEG(quality),
  };
};

/** Electron's own image codec (STORY-84): PNG and JPEG everywhere; an image it can't read comes back null. */
export const nativeImageCodec: ImageCodec = {
  decode: (bytes) => {
    const image = nativeImage.createFromBuffer(bytes);
    return image.isEmpty() ? null : decoded(image);
  },
};
