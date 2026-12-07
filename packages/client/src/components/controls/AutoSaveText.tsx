import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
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
  /** A text area: Enter starts a new line, and Ctrl+Enter (Cmd+Enter) saves. */
  multiline?: boolean;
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
 * Every Settings text field (STORY-80, ADR 0055). It saves itself when it is left or on Enter, and only when its text
 * changed, never per keystroke; Escape puts the stored value back. A quiet "Saved" fills the field's one status once
 * the save answers, and why not shows beside it when a save is refused, the typed text kept so it can be fixed.
 *
 * No edit is lost. One save is on its way at a time: leaving the field again meanwhile saves the newer text when the
 * first answers, and an answer, or a value from outside, never replaces text typed since that save was sent. A field
 * that goes away before it is left (a view changed by shortcut, a reload, a closed window) saves what it holds.
 */
export function AutoSaveText(props: AutoSaveTextProps) {
  const { id, value, aria, type = "text", multiline, className, min, max, children } = props;
  const [draft, setDraft] = useState(value);
  const [note, setNote] = useState<Note>(null);
  // Refs, not state: what was last stored and sent, and whether the field was left while a save was on its way,
  // are read from callbacks that outlive the render that made them (an answer, an unmount, a page hiding).
  const live = useRef({ draft: value, value, props });
  const stored = useRef(value);
  /** The last value given from outside, which the effect below follows. */
  const given = useRef(value);
  const sending = useRef<string | null>(null);
  const sent = useRef<string | null>(null);
  const again = useRef(false);
  useLayoutEffect(() => {
    live.current = { draft, value, props };
  });

  /** Text typed since the stored value, or since the last save was sent, is the user's: nothing replaces it. */
  useEffect(() => {
    // At mount the value is what the field started with: React may run this after an edit made as the field
    // appeared, so it must not put the value back over that edit.
    if (value === given.current) return;
    given.current = value;
    const was = stored.current;
    stored.current = value;
    const typed = live.current.draft.trim();
    // What was last sent counts as stored once it has answered: a refused text gives way to a value from outside.
    const answered = sending.current === null && typed === sent.current;
    if (typed === was.trim() || typed === value || answered) {
      setDraft(value);
      setNote((n) => (n?.kind === "error" ? null : n));
    }
  }, [value]);

  /** The text to send now, or null when there is nothing to save or it can't be. */
  const pending = useCallback((): string | null => {
    const text = live.current.draft.trim();
    if (text === stored.current.trim() || text === sending.current) return null;
    return live.current.props.invalid?.(text) ? null : text;
  }, []);
  const send = useCallback((text: string) => {
    sending.current = text;
    sent.current = text;
    return live.current.props.onSave(text === "" ? null : text);
  }, []);

  const commit = async (): Promise<void> => {
    if (sending.current !== null) {
      again.current = true;
      return;
    }
    const text = live.current.draft.trim();
    if (text === stored.current.trim()) {
      setNote((n) => (n?.kind === "error" ? null : n));
      return;
    }
    const refused = live.current.props.invalid?.(text) ?? null;
    if (refused) return setNote({ kind: "error", message: refused });
    const error = await send(text);
    sending.current = null;
    // Saved: the field now holds it, until the stored value that follows says otherwise.
    if (!error) stored.current = text;
    setNote(error ? { kind: "error", message: error } : { kind: "saved" });
    if (again.current) {
      again.current = false;
      await commit();
    }
  };

  // Going away before the field is left: a reload or a closed window, or the field unmounted.
  useEffect(() => {
    const flush = () => {
      const text = pending();
      if (text === null) return;
      void send(text).then((error) => {
        if (sending.current === text) sending.current = null;
        if (!error) stored.current = text;
      });
    };
    window.addEventListener("beforeunload", flush);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("beforeunload", flush);
      window.removeEventListener("pagehide", flush);
      flush();
    };
    // Once: pending and send read the latest through refs, so they never change.
  }, [pending, send]);

  const onKey = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (!multiline || e.ctrlKey || e.metaKey)) {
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

  const field = {
    className: `text-field ${className ?? ""}`.trim(),
    id,
    "aria-labelledby": aria.labelledBy,
    "aria-describedby":
      [aria.describedBy, note?.kind === "error" ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined,
    "aria-invalid": note?.kind === "error",
    value: draft,
    spellCheck: false,
    onChange: (e: { target: { value: string } }) => {
      setDraft(e.target.value);
      if (note?.kind === "saved") setNote(null);
    },
    onBlur: () => void commit(),
    onKeyDown: onKey,
  };
  return (
    <>
      {multiline ? (
        <textarea rows={Math.max(3, draft.split("\n").length)} {...field} />
      ) : (
        <input type={type} min={min} max={max} step={type === "number" ? 1 : undefined} {...field} />
      )}
      {/* Always there, so a screen reader hears "Saved" when it is filled. */}
      <span role="status" className="setting-help field-note">
        {note?.kind === "saved" ? AUTOSAVE_COPY.saved : ""}
      </span>
      {note?.kind === "error" && (
        <p role="alert" id={`${id}-error`} className="setting-help field-note field-error">
          {note.message}
        </p>
      )}
      {children?.(fill)}
    </>
  );
}
