/**
 * Characters that hide what a text says from who reads it, or make it read other than it is: one list for what refuses
 * them (an agent's request, review S2) and for what names them (a file's lines, STORY-26).
 */

type Range = readonly [from: number, to: number];

/** Never needed in a text: controls other than a tab and a new line, bidi embeddings, overrides and isolates, no-width spaces. */
const IN_TEXT: readonly Range[] = [
  [0x00, 0x08],
  [0x0b, 0x1f],
  [0x7f, 0x9f],
  [0x200b, 0x200b],
  [0x202a, 0x202e],
  [0x2060, 0x2060],
  [0x2066, 0x2069],
  [0xfeff, 0xfeff],
];

/**
 * What some languages' text may have, but nobody sees in code: direction marks, soft hyphens, fillers, tags, odd line ends,
 * and the variants of a character that only some fonts have. U+FE0F isn't one, as emoji need it.
 */
const IN_CODE: readonly Range[] = [
  [0x0a, 0x0a],
  [0xad, 0xad],
  [0x034f, 0x034f],
  [0x061c, 0x061c],
  [0x115f, 0x1160],
  [0x180e, 0x180e],
  [0x200e, 0x200f],
  [0x2028, 0x2029],
  [0x2061, 0x2064],
  [0x206a, 0x206f],
  [0x3164, 0x3164],
  [0xffa0, 0xffa0],
  [0xfff9, 0xfffb],
  [0xe0000, 0xe007f],
  [0xe0100, 0xe01ef],
];

const isIn = (ranges: readonly Range[], c: number) => ranges.some(([from, to]) => c >= from && c <= to);
/** Most text is plain ASCII, which has none but the controls. */
const plain = (c: number) => c >= 0x20 && c < 0x7f;

/** Whether the character with code `c` hides something in any text. */
export const hidesInText = (c: number): boolean => !plain(c) && isIn(IN_TEXT, c);

/**
 * Whether it does in code. The zero-width joiners (U+200C, U+200D) don't count, as emoji and some scripts need them; a
 * new line does, as no line or name has one.
 */
export const hidesInCode = (c: number): boolean => !plain(c) && (isIn(IN_TEXT, c) || isIn(IN_CODE, c));

/** `text` with each character that hides something in code named by its number instead. */
export function shownCode(text: string): string {
  let shown = "";
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    shown += hidesInCode(c) ? `[U+${c.toString(16).toUpperCase().padStart(4, "0")}]` : ch;
  }
  return shown;
}
