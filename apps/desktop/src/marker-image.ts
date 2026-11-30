/**
 * A sent annotation's screenshot with its marker drawn in (STORY-76, ADR 0049), the way the page's overlay shows it
 * (STORY-75, `MARKER_LOOK`): the box outlined, and its numbered badge just above the box's top left corner, on a clear
 * band added above the shot so the badge covers none of it. Pure, on raw BGRA pixels, so tests read its pixels;
 * `screenshot-marker.ts` decodes and encodes the PNG.
 */
import { MARKER_LOOK } from "@featra/client/annotate";
import { GLYPH_H, GLYPH_W, GLYPHS } from "./badge-image.ts";

/** An image as raw pixels, 4 bytes each in BGRA order, row by row. */
export interface Bitmap {
  width: number;
  height: number;
  data: Buffer;
}

const rgb = (hex: string): [number, number, number] => {
  const at = (i: number) => Number.parseInt(hex.slice(i, i + 2), 16);
  return [at(1), at(3), at(5)];
};
export const MARKER_BLUE = rgb(MARKER_LOOK.blue);
export const MARKER_WHITE: [number, number, number] = [0xff, 0xff, 0xff];

/** The marker's sizes in the shot's pixels, at `scale` pixels to a CSS px. */
function sizes(n: number, scale: number) {
  const s = Math.max(1, Math.round(scale));
  const digits = String(n);
  const dot = s;
  const text = (digits.length * GLYPH_W + (digits.length - 1)) * dot;
  const badge = MARKER_LOOK.badge * s;
  return {
    s,
    digits,
    dot,
    text,
    badge,
    badgeWidth: Math.max(badge, text + 2 * MARKER_LOOK.padding * s),
    gap: 2 * s,
    /** The clear band above the shot: the badge, with a gap above it and below it, so all of it shows. */
    band: badge + 4 * s,
    outline: MARKER_LOOK.outline * s,
    border: MARKER_LOOK.border * s,
  };
}

/**
 * `shot` with annotation `n`'s marker drawn in, at `scale` pixels to a CSS px (the page's pixel ratio): a new bitmap,
 * as wide as the shot or the badge, and taller by the badge's band. The band is clear but for the badge.
 */
export function markBitmap(shot: Bitmap, n: number, scale: number): Bitmap {
  const z = sizes(n, scale);
  const { band } = z;
  const width = Math.max(shot.width, z.badgeWidth);
  const height = shot.height + band;
  const data = Buffer.alloc(width * height * 4);
  const put = (x: number, y: number, [r, g, b]: readonly number[]) => {
    const at = (y * width + x) * 4;
    data[at] = b ?? 0;
    data[at + 1] = g ?? 0;
    data[at + 2] = r ?? 0;
    data[at + 3] = 255;
  };
  for (let y = 0; y < shot.height; y += 1)
    shot.data.copy(data, (y + band) * width * 4, y * shot.width * 4, (y + 1) * shot.width * 4);
  // The outline, on the shot's edges, inside it.
  for (let y = 0; y < shot.height; y += 1)
    for (let x = 0; x < shot.width; x += 1) {
      const edge = x < z.outline || y < z.outline || x >= shot.width - z.outline || y >= shot.height - z.outline;
      if (edge) put(x, y + band, MARKER_BLUE);
    }
  // The badge: a pill, white-bordered, with the number in white, at the band's left, a gap below its top.
  const r = z.badge / 2;
  const inPill = (x: number, y: number, inset: number) => {
    const cy = r;
    const rr = r - inset;
    if (y < inset || y >= z.badge - inset) return false;
    const cx = x < r ? r : x >= z.badgeWidth - r ? z.badgeWidth - r : x + 0.5;
    const dx = x + 0.5 - cx;
    const dy = y + 0.5 - cy;
    return dx * dx + dy * dy <= rr * rr;
  };
  const left = Math.floor((z.badgeWidth - z.text) / 2);
  const top = Math.floor((z.badge - GLYPH_H * z.dot) / 2);
  const ink = (x: number, y: number) => {
    const gx = Math.floor((x - left) / z.dot);
    const gy = Math.floor((y - top) / z.dot);
    if (x < left || y < top || gy >= GLYPH_H) return false;
    const glyph = GLYPHS[z.digits[Math.floor(gx / (GLYPH_W + 1))] ?? ""];
    const column = gx % (GLYPH_W + 1);
    return column < GLYPH_W && glyph?.[gy]?.[column] === "#";
  };
  for (let y = 0; y < z.badge; y += 1)
    for (let x = 0; x < z.badgeWidth; x += 1) {
      if (!inPill(x, y, 0)) continue;
      put(x, y + z.gap, inPill(x, y, z.border) && !ink(x, y) ? MARKER_BLUE : MARKER_WHITE);
    }
  return { width, height, data };
}

/**
 * The size to draw `shot` at, and the marker's scale there, so that the marked image has no side longer than `maxSide`
 * (an agent takes no larger): the shot is scaled down, its shape kept, by as much as its band needs too.
 */
export function fitShot(
  shot: { width: number; height: number },
  n: number,
  scale: number,
  maxSide: number,
): { width: number; height: number; scale: number } {
  const { band } = sizes(n, scale);
  // The band at a smaller scale is no taller, so fitting with this one is enough.
  const f = Math.min(1, maxSide / shot.width, (maxSide - band) / shot.height);
  if (f >= 1) return { ...shot, scale };
  return {
    width: Math.max(1, Math.floor(shot.width * f)),
    height: Math.max(1, Math.floor(shot.height * f)),
    scale: scale * f,
  };
}
