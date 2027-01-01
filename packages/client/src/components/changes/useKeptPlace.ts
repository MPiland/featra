import { useLayoutEffect, useRef } from "react";
import { placeOf } from "@featra/work-format/diff-text";

/** The class of each line's row, by which the scroller finds them. */
export const LINE_CLASS = "diff-line";

/** The rows, live and in order: a file can have thousands, so they are not copied. */
const rowsOf = (scroller: HTMLElement) => scroller.getElementsByClassName(LINE_CLASS);
type Rows = ReturnType<typeof rowsOf>;
const topOf = (row: Element | undefined | null) => (row instanceof HTMLElement ? row.offsetTop : 0);
const endOf = (row: Element | undefined) => (row instanceof HTMLElement ? row.offsetTop + row.offsetHeight : 0);

/** The first row that shows at `top`; the rows are in order, so this looks at few of them. */
function rowAt(rows: Rows, top: number): number {
  let from = 0;
  let to = rows.length - 1;
  while (from < to) {
    const mid = (from + to) >> 1;
    if (endOf(rows[mid]) <= top) from = mid + 1;
    else to = mid;
  }
  return from;
}

/**
 * Keeps the reader's place in a scroller of `lines` while the file changes under them (STORY-26): the line at the top
 * stays at the top, moved or not (`placeOf`). At the very top there is no place to keep, so new lines show.
 * Returns the scroller's `ref` and `onScroll`.
 */
export function useKeptPlace(lines: readonly string[]) {
  const scroller = useRef<HTMLDivElement>(null);
  const place = useRef<{ row: number; into: number } | null>(null);
  const before = useRef(lines);
  useLayoutEffect(() => {
    const was = before.current;
    before.current = lines;
    const el = scroller.current;
    if (was === lines || !el || !place.current) return;
    const row = placeOf(was, place.current.row, lines);
    place.current = { row, into: place.current.into };
    el.scrollTop = topOf(rowsOf(el)[row]) + place.current.into;
  }, [lines]);
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const rows = rowsOf(el);
    const row = rowAt(rows, el.scrollTop);
    place.current = el.scrollTop > 0 ? { row, into: el.scrollTop - topOf(rows[row]) } : null;
  };
  return { scroller, onScroll };
}
