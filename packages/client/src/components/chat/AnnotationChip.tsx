import { useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent } from "react";
import { LINE_COMMENT_COPY } from "@featra/work-format/line-comments";
import { SEND_COPY } from "../../annotation-send.ts";
import { CloseIcon } from "../icons.tsx";
import { cardPlace, revealBelow, visibleSpan, type CardPlace } from "./chip-place.ts";
import { Thumb } from "./Thumb.tsx";
import { Button } from "../controls/Button.tsx";

/**
 * An annotation, or a comment on changed lines (STORY-101), as its card shows it: its number, comment, and what it is
 * on.
 */
export interface ChipRow {
  number: number;
  /** What the row is known by while numbers shift; its number when left out. */
  key?: string;
  comment: string;
  kind: string;
  /** The element's text, as text: never markup. Empty when the page's text wasn't kept. */
  text: string;
  /** The screenshot's picture, shown in the composer's card only. */
  preview?: string | null;
  /** The code a comment is on, line by line. */
  code?: readonly string[];
  /** What became of that code since. */
  said?: string;
}

/** What the chip and its rows are called. */
export interface ChipWords {
  list: string;
  chip: (n: number) => string;
  clear: string;
  edit: (n: number) => string;
  remove: (n: number) => string;
  field: (n: number) => string;
}

const ANNOTATION_WORDS: ChipWords = {
  list: SEND_COPY.annotations,
  chip: SEND_COPY.chip,
  clear: SEND_COPY.clear,
  edit: SEND_COPY.edit,
  remove: SEND_COPY.remove,
  field: SEND_COPY.comment,
};

export const COMMENT_WORDS: ChipWords = { ...LINE_COMMENT_COPY, list: LINE_COMMENT_COPY.comments };

/** What the composer's chip can change; without it the chip and card are read-only, as in the thread. */
export interface ChipEdits {
  onComment: (n: number, comment: string) => void;
  onDelete: (n: number) => void;
  onClear: () => void;
}

interface ChipItemProps {
  row: ChipRow;
  edits?: Omit<ChipEdits, "onClear">;
  words?: ChipWords;
  /** The longest text its comment takes. */
  max?: number;
}

/** One annotation's or comment's row: where it can change with Edit and Delete; in the thread, only what was sent. */
export function ChipItem({ row, edits, words = ANNOTATION_WORDS, max }: ChipItemProps) {
  const [editing, setEditing] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const edited = useRef(false);
  // Edit opens the comment to change, focused; closing it gives focus back to Edit.
  useEffect(() => {
    if (editing) field.current?.focus();
    else if (edited.current) editButton.current?.focus();
    edited.current = editing;
  }, [editing]);
  const n = row.number;
  return (
    <li className="annotation-chip-row">
      <span className="annotation-n" aria-hidden="true">
        {n}
      </span>
      {edits && row.preview && <Thumb className="annotation-chip-shot" src={row.preview} alt={SEND_COPY.shot(n)} />}
      <div className="annotation-chip-body">
        <span className="annotation-chip-what">
          <span className="annotation-kind">{row.kind}</span>
          {row.text && <span className="annotation-chip-text">{row.text}</span>}
        </span>
        {row.said && <span className="annotation-chip-said">{row.said}</span>}
        {row.code && <pre className="annotation-chip-code">{row.code.join("\n")}</pre>}
        {editing && edits ? (
          <textarea
            ref={field}
            className="text-field"
            aria-label={words.field(n)}
            maxLength={max}
            rows={2}
            defaultValue={row.comment}
            onChange={(e) => edits.onComment(n, e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.preventDefault();
              e.stopPropagation();
              setEditing(false);
            }}
          />
        ) : (
          <span className={row.comment ? "annotation-chip-comment" : "annotation-chip-comment meta"}>
            {row.comment || SEND_COPY.noComment}
          </span>
        )}
      </div>
      {edits && (
        <span className="annotation-chip-actions" data-actions="annotation">
          {editing ? (
            <Button onClick={() => setEditing(false)}>{SEND_COPY.done}</Button>
          ) : (
            <Button ref={editButton} label={words.edit(n)} onClick={() => setEditing(true)}>
              {SEND_COPY.editShort}
            </Button>
          )}
          <Button variant="danger" label={words.remove(n)} onClick={() => edits.onDelete(n)}>
            {SEND_COPY.deleteShort}
          </Button>
        </span>
      )}
    </li>
  );
}

/**
 * The annotations going with a message, or sent with it (STORY-76, ADR 0049), or its comments on changed lines
 * (STORY-101), which `words` says: one chip, "Annotations · N", whose card
 * opens while the pointer or focus is on it and lists each annotation by its number. In the composer the card edits
 * and deletes them and the chip's ✕ removes them all; in the thread it is read-only. Escape closes the card.
 */
export function AnnotationChip(props: {
  rows: readonly ChipRow[];
  edits?: ChipEdits;
  words?: ChipWords;
  max?: number;
}) {
  const { rows, edits, words = ANNOTATION_WORDS, max } = props;
  const [open, setOpen] = useState(false);
  // The composer's card opens above its chip, and below it where it won't fit above. The thread's always opens below,
  // never over the message it describes, and the thread scrolls to show it whole.
  const editable = edits !== undefined;
  const [place, setPlace] = useState<CardPlace>("above");
  const wrap = useRef<HTMLDivElement>(null);
  const chipRef = useRef<HTMLSpanElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const card = useId();
  useLayoutEffect(() => {
    if (!open) return () => {};
    const measure = (reveal: boolean) => {
      const at = chipRef.current;
      if (!at || !cardRef.current) return;
      const height = cardRef.current.getBoundingClientRect().height;
      const view = visibleSpan(at);
      if (editable) {
        setPlace(cardPlace(at.getBoundingClientRect(), height, view, "above"));
        return;
      }
      const log = at.closest('[role="log"]');
      const by = reveal ? revealBelow(at.getBoundingClientRect(), height, view) : 0;
      if (log && by > 0) log.scrollTop += by;
    };
    measure(true);
    // Placed again while it is open: the card moves with what scrolls, and a resize can leave it no room.
    const onScroll = () => measure(false);
    const onResize = () => measure(true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open, editable]);
  if (!rows.length) return null;
  const leave = (e: FocusEvent) => {
    if (!wrap.current?.contains(e.relatedTarget)) setOpen(false);
  };
  return (
    // Its handlers only open and close the card, as a tooltip's do; what the user acts on is the buttons inside.
    // oxlint-disable-next-line jsx-a11y/no-static-element-interactions
    <div
      ref={wrap}
      className="annotation-chip-wrap"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => {
        if (!wrap.current?.contains(document.activeElement)) setOpen(false);
      }}
      onFocus={() => setOpen(true)}
      onBlur={leave}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !open) return;
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }}
    >
      <span ref={chipRef} className="annotation-chip">
        <button
          type="button"
          className="annotation-chip-open"
          data-control="disclosure"
          aria-expanded={open}
          aria-controls={card}
          onClick={() => setOpen(true)}
        >
          {words.chip(rows.length)}
        </button>
        {edits && (
          <Button
            variant="ghost"
            size="sm"
            className="annotation-chip-clear"
            icon={<CloseIcon />}
            label={words.clear}
            onClick={edits.onClear}
          />
        )}
      </span>
      <div
        ref={cardRef}
        id={card}
        className="annotation-chip-card"
        role="group"
        aria-label={words.list}
        data-place={editable ? place : "below"}
        hidden={!open}
      >
        <ol>
          {rows.map((row) => (
            <ChipItem key={row.key ?? row.number} row={row} edits={edits} words={words} max={max} />
          ))}
        </ol>
      </div>
    </div>
  );
}
