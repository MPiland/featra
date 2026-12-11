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
const CARD_LINE = /^\s+[-*]\s+Card:\s*(.+)$/i;

/** The marker id on a line, or null. */
const markerOf = (text: string): string | null => /<!--\s*featra:([\w-]+)\s*-->/.exec(text)?.[1] ?? null;

/** A line's text without its list mark, date and markers: what a reader calls the entry. */
const headText = (first: string) =>
  squash(
    withoutMarkers(first)
      .replace(ITEM, "")
      .replace(/^\d{4}-\d{2}-\d{2}\s+—\s+/, ""),
  );

/** The name an entry is known by: a bold term's or note's name, else its first line's text. */
export function entryKey(first: string): string {
  const head = headText(first);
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

/**
 * The entry `target` names: the one carrying its marker, else the one whose name or first line it is (case and spacing
 * aside). Two entries of that name are ambiguous: the caller names it by its marker instead.
 */
export function findEntry(lines: readonly Line[], target: string): Found {
  const starts = lines.flatMap((l, i) => (ITEM.test(l.text) ? [i] : []));
  const marked = starts.filter((i) => markerOf(lines[i]?.text ?? "") === target);
  const hits = marked.length
    ? marked
    : starts.filter((i) => {
        const text = lines[i]?.text ?? "";
        return same(entryKey(text), target) || same(headText(text), target);
      });
  if (hits.length === 0) return { ok: false, reason: "missing" };
  if (hits.length > 1) return { ok: false, reason: "ambiguous" };
  return { ok: true, span: spanAt(lines, hits[0] ?? 0) };
}

/** An entry's own lines. */
export const entryLines = (lines: readonly Line[], span: Span) => lines.slice(span.start, span.end).map((l) => l.text);

/** The entry's first line's text, as a reader names it. */
export const entryHead = (lines: readonly Line[], span: Span) => headText(lines[span.start]?.text ?? "");

/** Whether the entry's lines include one under it labelled `label` ("Superseded by"). */
export const hasDetail = (lines: readonly Line[], span: Span, label: string) =>
  entryLines(lines, span)
    .slice(1)
    .some((t) => new RegExp(`^\\s+[-*]\\s+${label}:`, "i").test(t));

/**
 * Whether card `card` logged the entry: a `Card:` line under it names the card, or its marker is one a hand-in of that
 * card wrote (`story-97-…`). Entries by hand, or by another card, are never the card's.
 */
export function loggedBy(lines: readonly Line[], span: Span, card: string): boolean {
  const own = entryLines(lines, span);
  const id = card.toLowerCase();
  if (own.slice(1).some((t) => same(CARD_LINE.exec(t)?.[1] ?? "", card))) return true;
  return markerOf(own[0] ?? "")?.startsWith(`${id}-`) === true;
}

/** The marker on the entry's first line, as written, or "" when it has none. */
export const markerText = (lines: readonly Line[], span: Span) => {
  const id = markerOf(lines[span.start]?.text ?? "");
  return id === null ? "" : entryMarker(id);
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
