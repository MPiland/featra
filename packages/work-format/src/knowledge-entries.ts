/**
 * Entries in a knowledge file (STORY-97): a top-level list item and the lines indented under it, as the files and the
 * MCP's log entries already write them. How one is found (by its marker or its first line), whose it is, and how it is
 * replaced, extended or taken out, with every other line, and its line break, kept as it was.
 */
import { same, squash } from "./card-report-input.ts";
import { entryMarker, eolOf, linesOf, withoutMarkers } from "./knowledge-log.ts";

export interface Line {
  text: string;
  end: string;
}

/** A file's text as lines, and back. */
export const toLines = (file: string): Line[] => (file === "" ? [] : linesOf(file));
export const fromLines = (lines: readonly Line[]): string => lines.map((l) => l.text + l.end).join("");

const ITEM = /^[-*]\s+/;
const UNDER = /^\s+\S/;

/**
 * The marker id that ends a line, or null: Featra puts an entry's marker last, so one anywhere else in a line is the
 * line's text (a hand-written note about a marker, say), never whose the entry is.
 */
export const markerOf = (text: string): string | null => /<!--\s*featra:([\w-]+)\s*-->\s*$/.exec(text)?.[1] ?? null;

/** A line's text without its list mark, date and markers: what a reader calls the entry. */
const headText = (first: string) =>
  squash(
    withoutMarkers(first)
      .replace(ITEM, "")
      .replace(/^\d{4}-\d{2}-\d{2}\s+—\s+/, ""),
  );

/** The name an entry titled `title` is known by: a bold term's or note's name, else the title itself. */
export function entryKey(title: string): string {
  const head = headText(title);
  const bold = /^\*\*(.+?)\*\*/.exec(head);
  return bold ? squash(bold[1] ?? "") : head;
}

/** Where an entry is: its first line, and the line after its last. */
export interface Span {
  start: number;
  end: number;
}

const spanAt = (lines: readonly Line[], start: number): Span => {
  let end = start + 1;
  while (end < lines.length && UNDER.test(lines[end]?.text ?? "")) end++;
  return { start, end };
};

export type Found = { ok: true; span: Span } | { ok: false; reason: "missing" | "ambiguous" };

/** An indented line that carries on the entry's title, not one of its detail items (`  - Why: …`). */
const WRAPPED = /^\s+(?![-*]\s)\S/;

/** An entry's own lines. */
export const entryLines = (lines: readonly Line[], span: Span) => lines.slice(span.start, span.end).map((l) => l.text);

/** The lines of the entry's title: its first, and those that carry it on when the file wraps it. */
function titleLines(lines: readonly Line[], span: Span): string[] {
  const [first = "", ...rest] = entryLines(lines, span);
  const wrapped: string[] = [];
  for (const t of rest) {
    if (!WRAPPED.test(t)) break;
    wrapped.push(t);
  }
  return [first, ...wrapped];
}

/** The entry's whole title, as a reader names it: wrapped lines joined, without its list mark, date or marker. */
export const entryTitle = (lines: readonly Line[], span: Span): string => headText(titleLines(lines, span).join(" "));

/** The id of the marker that ends the entry's title, or null when it has none. */
export const entryMarkerId = (lines: readonly Line[], span: Span): string | null =>
  markerOf(titleLines(lines, span).at(-1) ?? "");

/** One entry of a file: where it is, its whole title and the name it is known by. */
export interface Entry {
  span: Span;
  title: string;
  key: string;
  marker: string | null;
}

/** Every entry of the file, in order. */
export function entriesOf(lines: readonly Line[]): Entry[] {
  return lines.flatMap((l, i) => {
    if (!ITEM.test(l.text)) return [];
    const span = spanAt(lines, i);
    const title = entryTitle(lines, span);
    return [{ span, title, key: entryKey(title), marker: entryMarkerId(lines, span) }];
  });
}

/**
 * The entry `target` names: the one carrying its marker, else the one whose name or whole title it is (case and
 * spacing aside). Two entries of that name are ambiguous: the caller names it by its marker instead.
 */
export function findEntry(lines: readonly Line[], target: string): Found {
  const all = entriesOf(lines);
  const marked = all.filter((e) => e.marker === target);
  const hits = marked.length ? marked : all.filter((e) => same(e.key, target) || same(e.title, target));
  const [hit] = hits;
  if (!hit) return { ok: false, reason: "missing" };
  if (hits.length > 1) return { ok: false, reason: "ambiguous" };
  return { ok: true, span: hit.span };
}

/** The values of the entry's detail lines labelled `label` ("Answers"), each squashed. */
export const detailsOf = (lines: readonly Line[], span: Span, label: string): string[] =>
  entryLines(lines, span)
    .slice(1)
    .flatMap((t) => {
      const value = new RegExp(`^\\s+[-*]\\s+${label}:\\s*(.*)$`, "i").exec(t)?.[1];
      return value === undefined ? [] : [squash(withoutMarkers(value))];
    });

/** Whether the entry's lines include one under it labelled `label` ("Superseded by"). */
export const hasDetail = (lines: readonly Line[], span: Span, label: string) =>
  detailsOf(lines, span, label).length > 0;

/**
 * Whether card `card` logged the entry: a `Card:` line under it names the card, or the marker ending its title is one
 * a hand-in of that card wrote (`story-97-…`). Entries by hand, or by another card, are never the card's.
 */
export function loggedBy(lines: readonly Line[], span: Span, card: string): boolean {
  if (detailsOf(lines, span, "Card").some((c) => same(c, card))) return true;
  return entryMarkerId(lines, span)?.startsWith(`${card.toLowerCase()}-`) === true;
}

/**
 * The marker a fix keeps: the last one in the entry's title, even with text after it (the user's own words added
 * later), or "" when it has none. A fix puts it back at the end, where it says whose the entry is.
 */
export const markerText = (lines: readonly Line[], span: Span) => {
  const ids = [
    ...titleLines(lines, span)
      .join(" ")
      .matchAll(/<!--\s*featra:([\w-]+)\s*-->/g),
  ].map((m) => m[1]);
  const id = ids.at(-1);
  return id === undefined ? "" : entryMarker(id);
};
/** Lines of `text` (one or more, "\n" separated) in the file's own line ending. */
const asLines = (text: string, eol: string): Line[] => text.split("\n").map((t) => ({ text: t, end: eol }));

/** The file's text with the entry at `span` replaced by `text`. */
export function replaceEntry(file: string, span: Span, text: string): string {
  const lines = toLines(file);
  const eol = eolOf(file);
  const last = lines[span.end - 1]?.end ?? eol;
  const added = asLines(text, eol);
  const tail = added.at(-1);
  if (tail) tail.end = last;
  lines.splice(span.start, span.end - span.start, ...added);
  return fromLines(lines);
}

/** The file's text with a detail line (`  - text`) added under the entry at `span`, after its other lines. */
export function addDetail(file: string, span: Span, text: string): string {
  const lines = toLines(file);
  const eol = eolOf(file);
  const before = lines[span.end - 1];
  // The entry may be the file's last line, with no line break after it.
  if (before && before.end === "") before.end = eol;
  lines.splice(span.end, 0, { text: `  - ${text}`, end: eol });
  return fromLines(lines);
}

/** The file's text without the entry at `span`; a blank line left at the end of the file goes with it. */
export function removeSpan(file: string, span: Span): string {
  const lines = toLines(file);
  lines.splice(span.start, span.end - span.start);
  const rest = lines.slice(span.start);
  if (rest.every((l) => l.text.trim() === "")) {
    while (lines.length > 0 && lines.at(-1)?.text.trim() === "") lines.pop();
    const last = lines.at(-1);
    if (last) last.end = last.end || eolOf(file);
  }
  return fromLines(lines);
}
