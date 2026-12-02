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
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
    onClick: () => void;
  };
  /** On the list item that holds the row and its card. */
  item: {
    onPointerEnter: () => void;
    onPointerLeave: () => void;
    onBlur: (e: FocusEvent<HTMLElement>) => void;
  };
}

/** A timer that runs one thing later, for one chat; starting it again replaces what it would run. */
class ChatTimer {
  private handle: ReturnType<typeof setTimeout> | undefined;
  private owner: string | null = null;

  start(id: string, ms: number, run: () => void) {
    clearTimeout(this.handle);
    this.owner = id;
    this.handle = setTimeout(() => {
      this.owner = null;
      run();
    }, ms);
  }

  /** Stops it, only if it runs for `id` when one is given. */
  stop(id?: string) {
    if (id !== undefined && this.owner !== id) return;
    clearTimeout(this.handle);
    this.owner = null;
  }
}

function useTimer() {
  const [timer] = useState(() => new ChatTimer());
  useEffect(() => () => timer.stop(), [timer]);
  return timer;
}

/**
 * One hover card at a time for the chat list (STORY-86): a row's card opens after the pointer rests on it, or at once
 * when the row gets keyboard focus; it closes on Escape (anywhere while focus is outside the list), when focus leaves
 * the row and its card, when the list scrolls, a moment after the pointer leaves both (unless focus is in the card),
 * and when its chat no longer has a question (`has`). Tab goes row to row: the card's controls take focus only once
 * the user enters it with ArrowRight (`entered`). Closing with focus in the card puts focus back on the row, without
 * opening it again.
 */
export function useHoverCard(has: (id: string) => boolean) {
  const [open, setOpen] = useState<string | null>(null);
  const [entered, setEntered] = useState(false);
  // The open delay and the close grace are separate: a row passed over never touches an open card's close.
  const opening = useTimer();
  const closing = useTimer();
  const anchor = useRef<HTMLElement | null>(null);
  const card = useRef<HTMLElement | null>(null);
  // The chat whose card is open now, for what lands later (a slow answer, a timer).
  const current = useRef<string | null>(null);
  // A press focuses the row too: that focus opens the chat, not the card.
  const pressed = useRef(false);
  // Focus the card itself put back on the row.
  const returned = useRef(false);

  // The question went away (answered elsewhere, the chat stopped): the card goes, and the next one waits to be asked.
  if (open !== null && !has(open)) {
    setOpen(null);
    setEntered(false);
  }

  const focusInCard = () => card.current?.contains(document.activeElement) === true;

  /** Puts focus back on the card's row, quietly; the same for the hook's life, so a card going away can call it. */
  const [toRow] = useState(() => () => {
    const row = anchor.current;
    if (!row || document.activeElement === row) return;
    returned.current = true;
    row.focus();
  });

  /** Closes the card; focus that was in it, or `back`, goes back to its row. */
  const close = (back = false) => {
    opening.stop();
    closing.stop();
    if (back || focusInCard()) toRow();
    current.current = null;
    setOpen(null);
    setEntered(false);
  };

  const show = (id: string, row: HTMLElement) => {
    opening.stop();
    closing.stop();
    if (!has(id)) return;
    anchor.current = row;
    current.current = id;
    setOpen(id);
    setEntered(false);
  };

  /** Chat `id`'s answer was taken: its card closes, if it is still the one open. */
  const answered = (id: string) => {
    if (current.current !== id) return;
    close(focusInCard() || document.activeElement === document.body);
  };

  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  // While a card is open: Escape closes it wherever focus is, and a scroll of the list it sits beside closes it.
  useEffect(() => {
    if (open === null) return undefined;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const inList = anchor.current?.closest("li")?.contains(document.activeElement) === true;
      // Only the card's own Escape is kept from the rest of the app.
      if (inList) e.stopPropagation();
      closeRef.current(inList);
    };
    const onScroll = () => closeRef.current();
    const list = anchor.current?.closest("#sidebar");
    document.addEventListener("keydown", onKey, true);
    list?.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      list?.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  /** The handlers for the row of chat `id`. */
  const props = (id: string): HoverRowProps => ({
    row: {
      onPointerEnter: ({ currentTarget }) => {
        if (open === id) closing.stop(id);
        else if (has(id)) opening.start(id, HOVER_OPEN_MS, () => show(id, currentTarget));
      },
      onPointerDown: () => void (pressed.current = true),
      onFocus: (e) => {
        const quiet = pressed.current || returned.current;
        pressed.current = false;
        returned.current = false;
        if (!quiet) show(id, e.currentTarget);
      },
      onKeyDown: (e) => {
        if (e.key !== "ArrowRight" || open !== id) return;
        e.preventDefault();
        setEntered(true);
        // The card's first control, reachable once entered.
        card.current?.querySelector<HTMLElement>("button, input")?.focus();
      },
      onClick: () => {
        pressed.current = false;
        if (open !== null) close();
        else opening.stop();
      },
    },
    item: {
      onPointerEnter: () => {
        if (open === id) closing.stop(id);
      },
      onPointerLeave: () => {
        opening.stop(id);
        if (open === id && !focusInCard()) closing.start(id, HOVER_CLOSE_MS, () => close());
      },
      onBlur: (e) => {
        if (open === id && !e.currentTarget.contains(e.relatedTarget)) close();
      },
    },
  });

  // The row's getter, the same for the hook's life: the card places itself against it.
  const [anchorOf] = useState(() => () => anchor.current);

  return { open, entered, card, anchor: anchorOf, toRow, close, answered, props };
}
