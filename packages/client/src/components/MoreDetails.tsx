import { HIDDEN_COPY } from "@featra/work-format/hidden-detail";

/**
 * The text as it was, behind a Details disclosure (STORY-81, ADR 0056): shown where a view took machine detail (front
 * matter, session ids, temp or worktree paths) out of what it shows, so nothing is lost.
 */
export function MoreDetails({ text }: { text: string }) {
  return (
    <details className="more-details">
      <summary>{HIDDEN_COPY.details}</summary>
      <pre>{text}</pre>
    </details>
  );
}
