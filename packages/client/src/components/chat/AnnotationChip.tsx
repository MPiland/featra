import { useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent } from "react";
import { SEND_COPY } from "../../annotation-send.ts";
import { CloseIcon } from "../icons.tsx";
import { cardPlace, revealBelow, visibleSpan, type CardPlace } from "./chip-place.ts";
import { Thumb } from "./Thumb.tsx";

/** An annotation as its card shows it: its number, comment, the element's kind and text, and its screenshot. */
export interface ChipRow {
  number: number;
  comment: string;
  kind: string;
  /** The element's text, as text: never markup. Empty when the page's text wasn't kept. */
  text: string;
  /** The screenshot's picture, shown in the composer's card only. */
  preview?: string | null;
}

/** What the composer's chip can change; without it the chip and card are read-only, as in the thread. */
export interface ChipEdits {
  onComment: (n: number, comment: string) => void;
  onDelete: (n: number) => void;
  onClear: () => void;
}

/** One annotation's row: in the composer with its screenshot, Edit and Delete; in the thread, only what was sent. */
function Row({ row, edits }: { row: ChipRow; edits?: ChipEdits }) {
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
        {editing && edits ? (
          <textarea
            ref={field}
            className="text-field"
            aria-label={SEND_COPY.comment(n)}
            rows={2}
            defaultValue={row.comment}
            onChange={(e) => edits.onComment(n, e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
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
        <span className="annotation-chip-actions">
          {editing ? (
            <button type="button" className="btn" onClick={() => setEditing(false)}>
              {SEND_COPY.done}
            </button>
          ) : (
            <button
              ref={editButton}
              type="button"
              className="btn"
              aria-label={SEND_COPY.edit(n)}
              onClick={() => setEditing(true)}
            >
              {SEND_COPY.editShort}
            </button>
          )}
          <button type="button" className="btn" aria-label={SEND_COPY.remove(n)} onClick={() => edits.onDelete(n)}>
            {SEND_COPY.deleteShort}
          </button>
        </span>
      )}
    </li>
  );
}

/**
 * The annotations going with a message, or sent with it (STORY-76, ADR 0049): one chip, "Annotations · N", whose card
 * opens while the pointer or focus is on it and lists each annotation by its number. In the composer the card edits
 * and deletes them and the chip's ✕ removes them all; in the thread it is read-only. Escape closes the card.
 */
export function AnnotationChip({ rows, edits }: { rows: readonly ChipRow[]; edits?: ChipEdits }) {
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
          aria-expanded={open}
          aria-controls={card}
          onClick={() => setOpen(true)}
        >
          {SEND_COPY.chip(rows.length)}
        </button>
        {edits && (
          <button type="button" className="annotation-chip-clear" aria-label={SEND_COPY.clear} onClick={edits.onClear}>
            <CloseIcon />
          </button>
        )}
      </span>
      <div
        ref={cardRef}
        id={card}
        className="annotation-chip-card"
        role="group"
        aria-label={SEND_COPY.annotations}
        data-place={editable ? place : "below"}
        hidden={!open}
      >
        <ol>
          {rows.map((row) => (
            <Row key={row.number} row={row} edits={edits} />
          ))}
        </ol>
      </div>
    </div>
  );
}
