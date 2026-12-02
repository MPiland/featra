import { useState, type MouseEvent } from "react";
import { HIDDEN_COPY, shownText } from "@featra/work-format/hidden-detail";

/**
 * The text as it was, behind a Details disclosure (STORY-81, ADR 0056): shown where a view took machine detail (front
 * matter, session ids, temp or worktree paths) out of what it shows, so nothing is lost. The text is rendered only while
 * the disclosure is open: a closed <details> still keeps its body in the page's text, where it would be read, copied
 * and found as if shown.
 */
export function MoreDetails({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const toggle = (event: MouseEvent) => {
    event.preventDefault();
    setOpen((was) => !was);
  };
  return (
    <details className="more-details" open={open}>
      <summary onClick={toggle}>{HIDDEN_COPY.details}</summary>
      {open && <pre>{text}</pre>}
    </details>
  );
}

/** Agent-written text as the user reads it, then Details when anything was left out: for inside a block. */
export function ShownParts({ text }: { text: string }) {
  const shown = shownText(text);
  return (
    <>
      {shown.text}
      {shown.hidden && <MoreDetails text={text} />}
    </>
  );
}

/** Agent-written text in its own element, with Details after it when anything was left out. */
export function Shown({ text, as: As = "p", className }: { text: string; as?: "p" | "span"; className?: string }) {
  const shown = shownText(text);
  return (
    <>
      <As className={className}>{shown.text}</As>
      {shown.hidden && <MoreDetails text={text} />}
    </>
  );
}
