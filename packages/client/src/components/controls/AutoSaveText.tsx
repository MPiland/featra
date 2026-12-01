import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { RowAria } from "./SettingRow.tsx";

/** What a field that saves itself says (STORY-80). */
export const AUTOSAVE_COPY = { saved: "Saved" } as const;

export interface AutoSaveTextProps {
  /** The input's id. */
  id: string;
  /** The stored value; "" when there is none. */
  value: string;
  aria: RowAria;
  type?: "text" | "number";
  /** More field classes: `number-field` for a short number. */
  className?: string;
  min?: number;
  max?: number;
  /** Why the typed text can't be saved, or null; checked before anything is sent. */
  invalid?: (text: string) => string | null;
  /** Saves the trimmed text, null when it is empty: resolves to null when saved, or why not. */
  onSave: (text: string | null) => Promise<string | null>;
  /** Under the field: anything that fills it (a proposal's "Use this"), given a way to fill it and focus it. */
  children?: (fill: (text: string) => void) => ReactNode;
}

type Note = { kind: "saved" } | { kind: "error"; message: string } | null;

/**
 * A Settings text field that saves itself (STORY-80, ADR 0055): when it is left or on Enter, and only when its text
 * changed, never per keystroke. Escape puts the stored value back. A quiet "Saved" shows beside it once the save
 * answers, and why not when a save is refused, in which case the typed text stays so it can be fixed.
 */
export function AutoSaveText(props: AutoSaveTextProps) {
  const { id, value, aria, type = "text", className, min, max, invalid, onSave, children } = props;
  const [draft, setDraft] = useState(value);
  const [stored, setStored] = useState(value);
  const [note, setNote] = useState<Note>(null);
  // A ref, not state: Enter then leaving the field fire in the same tick, and must save once.
  const busy = useRef(false);

  // A new stored value (this save's answer, or another change) replaces the text.
  if (value !== stored) {
    setStored(value);
    setDraft(value);
  }

  const commit = async () => {
    const text = draft.trim();
    if (busy.current) return;
    if (text === value) {
      if (note?.kind === "error") setNote(null);
      return;
    }
    const refused = invalid?.(text) ?? null;
    if (refused) return setNote({ kind: "error", message: refused });
    busy.current = true;
    const error = await onSave(text === "" ? null : text);
    busy.current = false;
    setNote(error ? { kind: "error", message: error } : { kind: "saved" });
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void commit();
    } else if (e.key === "Escape" && draft !== value) {
      e.stopPropagation(); // Escape puts the value back, and closes nothing behind it
      setDraft(value);
      setNote(null);
    }
  };
  const fill = (text: string) => {
    setDraft(text);
    setNote(null);
    // By id, not a ref: the children get `fill` while the field renders.
    document.getElementById(id)?.focus();
  };

  return (
    <>
      <input
        type={type}
        className={`text-field ${className ?? ""}`.trim()}
        id={id}
        min={min}
        max={max}
        step={type === "number" ? 1 : undefined}
        aria-labelledby={aria.labelledBy}
        aria-describedby={
          [aria.describedBy, note?.kind === "error" ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined
        }
        aria-invalid={note?.kind === "error"}
        value={draft}
        spellCheck={false}
        onChange={(e) => {
          setDraft(e.target.value);
          if (note?.kind === "saved") setNote(null);
        }}
        onBlur={() => void commit()}
        onKeyDown={onKey}
      />
      {note?.kind === "saved" && (
        <span role="status" className="setting-help field-note">
          {AUTOSAVE_COPY.saved}
        </span>
      )}
      {note?.kind === "error" && (
        <p role="alert" id={`${id}-error`} className="setting-help field-note field-error">
          {note.message}
        </p>
      )}
      {children?.(fill)}
    </>
  );
}
