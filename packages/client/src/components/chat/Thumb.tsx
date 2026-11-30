import { useState } from "react";

interface Size {
  width: number;
  height: number;
}

/**
 * How an annotation's screenshot fills its thumbnail (STORY-76): from its top left at a readable scale, cropped, so a
 * wide element shows its start rather than shrinking to nothing; whole only when it is no larger than the box.
 */
export function thumbFit(shot: Size, box: Size): "cover" | "contain" {
  return shot.width <= box.width && shot.height <= box.height ? "contain" : "cover";
}

/** A screenshot's thumbnail, fitted to its box by `thumbFit` once it has loaded. */
export function Thumb({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [fit, setFit] = useState<"cover" | "contain">("cover");
  return (
    <img
      src={src}
      alt={alt}
      className={className}
      data-fit={fit}
      onLoad={(e) => {
        const img = e.currentTarget;
        setFit(
          thumbFit(
            { width: img.naturalWidth, height: img.naturalHeight },
            { width: img.clientWidth, height: img.clientHeight },
          ),
        );
      }}
    />
  );
}
