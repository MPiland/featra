import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";

/** How long the pointer rests on a row before its card opens: a pass over the list opens nothing (STORY-86). */
export const HOVER_OPEN_MS = 400;
/** How long a card stays once the pointer leaves, so the pointer can travel from the row into it. */
export const HOVER_CLOSE_MS = 200;

/** The handlers a chat row and its list item take for its card. */
export interface HoverRowProps {
  /** On the row's button. */
  row: {
    onPointerEnter: (e: { currentTarget: HTMLElement }) => void;
    onPointerDown: () => void;
    onFocus: (e: FocusEvent<HTMLElement>) => void;
    onClick: () => void;
  };
  /** On the list item that holds the row and its card. */
  item: {
    onPointerEnter: () => void;
    onPointerLeave: () => void;
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
    onBlur: (e: FocusEvent<HTMLElement>) => void;
  };
}

/**
 * One hover card at a time for the chat list (STORY-86): a row's card opens after the pointer rests on it, or at once
 * when the row gets keyboard focus; it closes on Escape, when focus leaves the row and its card, and a moment after the
 * pointer leaves both, unless focus is in the card (a reply being typed). Closing from inside the card puts focus back
 * on the row, without opening it again.
 */
export function useHoverCard() {
  const [open, setOpen] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const anchor = useRef<HTMLElement | null>(null);
  const card = useRef<HTMLElement | null>(null);
  // A press focuses the row too: that focus opens the chat, not the card.
  const pressed = useRef(false);
  // Focus the card itself put back on the row.
  const returned = useRef(false);

  const cancel = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
  };
  const later = (ms: number, run: () => void) => {
    cancel();
    timer.current = setTimeout(run, ms);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const focusInCard = () => card.current?.contains(document.activeElement) === true;

  /** Closes the card; focus that was in it, or `toRow`, goes back to its row. */
  const close = (toRow = false) => {
    cancel();
    const row = anchor.current;
    if (row && (toRow || focusInCard()) && document.activeElement !== row) {
      returned.current = true;
      row.focus();
    }
    setOpen(null);
  };

  const show = (id: string, row: HTMLElement) => {
    cancel();
    anchor.current = row;
    setOpen(id);
  };

  /** The handlers for the row of chat `id`; `has` says whether it has a card to show. */
  const props = (id: string, has: boolean): HoverRowProps => ({
    row: {
      onPointerEnter: ({ currentTarget }) => {
        if (!has) return;
        if (open === id) cancel();
        else later(HOVER_OPEN_MS, () => show(id, currentTarget));
      },
      onPointerDown: () => void (pressed.current = true),
      onFocus: (e) => {
        const quiet = pressed.current || returned.current;
        pressed.current = false;
        returned.current = false;
        if (has && !quiet) show(id, e.currentTarget);
      },
      onClick: () => {
        pressed.current = false;
        if (open !== null) close();
        else cancel();
      },
    },
    item: {
      onPointerEnter: () => {
        if (open === id) cancel();
      },
      onPointerLeave: () => {
        if (open !== id) return cancel();
        if (!focusInCard()) later(HOVER_CLOSE_MS, () => close());
      },
      onKeyDown: (e) => {
        if (e.key !== "Escape" || open !== id) return;
        e.stopPropagation();
        close(true);
      },
      onBlur: (e) => {
        if (open === id && !e.currentTarget.contains(e.relatedTarget)) close();
      },
    },
  });

  // One getter for the card's life, so placing it runs once, not on every render.
  const [anchorOf] = useState(() => () => anchor.current);

  return { open, card, anchor: anchorOf, close, props };
}
