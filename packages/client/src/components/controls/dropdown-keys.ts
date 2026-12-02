/**
 * A dropdown's typeahead (STORY-78), as a native select does it: the keys typed within half a second of each other
 * make one word, and the list moves to the first choice whose label starts with it. One letter typed again and again
 * moves on through the choices that start with it instead, round to the start.
 */
export const TYPEAHEAD_MS = 500;

/** What has been typed so far, and when the last key was. */
export interface Typed {
  text: string;
  at: number;
}

/** Adds a key to what was typed, or starts again when the last key was too long ago. */
export function typeInto(typed: Typed | null, key: string, now: number): Typed {
  const fresh = typed === null || now - typed.at > TYPEAHEAD_MS;
  return { text: (fresh ? "" : typed.text) + key.toLowerCase(), at: now };
}

/** Whether a key typed now carries on a word (so a space is part of it, not a choose). */
export const typing = (typed: Typed | null, now: number) => typed !== null && now - typed.at <= TYPEAHEAD_MS;

/**
 * The choice that `text` picks from `current` (-1 for none). A repeated single letter cycles from the choice after
 * `current`; a word matches from `current` itself, so each letter added keeps the choice while it still fits.
 */
export function typeaheadMatch(labels: readonly string[], current: number, text: string): number | undefined {
  const cycling = text.length > 0 && text === text.charAt(0).repeat(text.length);
  const word = cycling ? text.slice(0, 1) : text;
  const start = cycling ? current + 1 : Math.max(0, current);
  const order = labels.map((_, i) => (start + i + labels.length) % labels.length);
  return order.find((i) => labels[i]?.toLowerCase().startsWith(word));
}

/** A key that types: one printable character with no Ctrl, Cmd or Alt. A space types only inside a word. */
export const printable = (e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean }, inWord: boolean) =>
  e.key.length === 1 && (e.key !== " " || inWord) && !e.ctrlKey && !e.metaKey && !e.altKey;
