import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { placeOf } from "@featra/work-format/diff-text";

/** Lines `from` to `to` among all the lines shown, in order. */
export interface LineRange {
  from: number;
  to: number;
}

/** What a line's number does (STORY-101): each is given its place among all the lines shown. */
export interface NumberActions {
  down: (e: PointerEvent, line: number) => void;
  over: (line: number) => void;
  /** Enter, Space, or a screen reader's own click: a pointer's ends with `down`'s release. */
  press: (line: number) => void;
  key: (e: KeyboardEvent, line: number) => void;
  focus: (line: number) => void;
  blur: () => void;
}

interface PickerProps {
  /** Every line shown, by its side and text. */
  lines: readonly string[];
  /** The part of the file line `i` is in: a comment stays inside one. */
  partOf: (line: number) => LineRange;
  /** The lines the open comment is on, which Shift extends; null when none is open here. */
  open: LineRange | null;
  /** The user chose `range`, `extended` when it grew or shrank the open comment's. False when it can't be taken. */
  onPick: (range: LineRange, extended: boolean) => boolean;
}

const PAGE = 20;
const ordered = (a: number, b: number): LineRange => ({ from: Math.min(a, b), to: Math.max(a, b) });
/** The attribute each number has, which focus is moved by. */
const numberAt = (line: number) => `[data-index="${line}"]`;

/**
 * Choosing lines by their numbers (STORY-101), with the pointer or the keyboard. A click takes a line, a drag or Shift
 * more of them. The numbers are one stop in the Tab order: the arrows, Home, End and the page keys move between them,
 * with Shift they take more lines, Enter or Space comments on what is taken, and Escape lets a range go.
 */
export function useLinePicker({ lines, partOf, open, onPick }: PickerProps) {
  const [state, setState] = useState<{ lines: readonly string[]; active: number; start: number | null }>({
    lines,
    active: 0,
    start: null,
  });
  // The file changed under it: the line the keyboard is on stays that line, and a range half chosen is let go.
  if (state.lines !== lines)
    setState({ lines, active: Math.max(0, placeOf(state.lines, state.active, lines)), start: null });
  const { active, start } = state;
  const root = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  // What the pointer takes so far: its release can come before the last move is drawn.
  const drag = useRef<{ from: number; to: number; extended: boolean; end: () => void } | null>(null);
  useEffect(() => () => drag.current?.end(), []);
  useEffect(() => {
    // The number that had focus can go with its line: the one in its place takes it, so the keyboard isn't lost.
    if (focused.current && document.activeElement === document.body)
      root.current?.querySelector<HTMLElement>(numberAt(active))?.focus();
  });

  const range = start === null ? null : ordered(start, active);
  const within = (line: number, of: number) => {
    const part = partOf(of);
    return Math.min(part.to, Math.max(part.from, line));
  };
  const go = (line: number, from: number | null) => setState({ lines, active: line, start: from });
  const pick = (next: LineRange, extended = false) => {
    // One that can't be taken stays chosen, to be made smaller.
    if (onPick(next, extended)) setState((now) => ({ ...now, start: null }));
  };

  const now: NumberActions = {
    down(e, line) {
      if (e.button !== 0) return;
      // Shift takes the lines from the open comment's far end, or from the line chosen last.
      const extended = e.shiftKey && open !== null && within(line, open.from) === line;
      const anchor = extended ? (line < open.from ? open.to : open.from) : (start ?? active);
      const from = e.shiftKey && within(line, anchor) === line ? anchor : line;
      go(line, from);
      const end = () => {
        window.removeEventListener("pointerup", up);
        window.removeEventListener("pointercancel", end);
        drag.current = null;
      };
      const up = () => {
        const taken = drag.current;
        end();
        if (taken) latest.current.pick(ordered(taken.from, taken.to), taken.extended);
      };
      drag.current?.end();
      drag.current = { from, to: line, extended, end };
      window.addEventListener("pointerup", up);
      window.addEventListener("pointercancel", end);
    },
    over(line) {
      const taken = drag.current;
      if (!taken) return;
      taken.to = within(line, taken.from);
      go(taken.to, taken.from);
    },
    press: (line) => pick(range && line >= range.from && line <= range.to ? range : { from: line, to: line }),
    key(e, line) {
      if (e.key === "Escape" && range && range.from !== range.to) {
        e.preventDefault();
        go(active, null);
        return;
      }
      const last = lines.length - 1;
      const keys: Partial<Record<string, number>> = {
        ArrowDown: line + 1,
        ArrowUp: line - 1,
        PageDown: line + PAGE,
        PageUp: line - PAGE,
        Home: 0,
        End: last,
      };
      const to = keys[e.key];
      if (to === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      const from = e.shiftKey ? (start ?? line) : null;
      const next = from === null ? Math.min(last, Math.max(0, to)) : within(to, from);
      go(next, from);
      root.current?.querySelector<HTMLElement>(numberAt(next))?.focus();
    },
    focus(line) {
      focused.current = true;
      // Moved here by a key, it has its range already.
      setState((s) => (s.active === line ? s : { ...s, active: line, start: null }));
    },
    blur() {
      focused.current = false;
    },
  };
  // The lines keep the same actions from render to render, so only those that change are drawn again.
  const latest = useRef({ ...now, pick });
  useEffect(() => {
    latest.current = { ...now, pick };
  });
  const actions = useMemo<NumberActions>(
    () => ({
      down: (e, line) => latest.current.down(e, line),
      over: (line) => latest.current.over(line),
      press: (line) => latest.current.press(line),
      key: (e, line) => latest.current.key(e, line),
      focus: (line) => latest.current.focus(line),
      blur: () => latest.current.blur(),
    }),
    [],
  );
  /** Gives line `line`'s number focus, as when the comment on it closes. */
  const focusLine = (line: number) => root.current?.querySelector<HTMLElement>(numberAt(line))?.focus();
  return { root, active, range, actions, focusLine };
}
