import { useState, type MouseEvent } from "react";
import { HIDDEN_COPY } from "@featra/work-format/hidden-detail";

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
