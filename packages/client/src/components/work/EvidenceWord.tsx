import type { ReactNode } from "react";
import { evidenceMeaning } from "@featra/work-format/evidence-ladder";

/**
 * An evidence word (Reported, Verified, Proven, Accepted, Held, Merged) that explains itself (STORY-81): its one
 * definition, from work-format's EVIDENCE_WORDS, shows in the shared tooltip on hover. `before` is text read with the
 * word ("· "), kept in the same element so the word and its tooltip stay one mark. Any other word is plain text.
 */
export function EvidenceWord({ word, before, className }: { word: string; before?: ReactNode; className?: string }) {
  const meaning = evidenceMeaning(word);
  const classes = [meaning ? "evidence-word" : null, className].filter(Boolean).join(" ") || undefined;
  return (
    <span className={classes} data-tip={meaning ?? undefined}>
      {before}
      {word}
    </span>
  );
}
