/**
 * Copy for a card's evidence and its action bar (STORY-79, ADR 0054): the ladder stepper in the card pane's header, its
 * pips on a story's Work row, each criterion's standing, the gaps and the More menu. The ladder's step names and the
 * gaps' sentences come from work-format, which works them out.
 */
import { LADDER_LABELS, type LadderStep } from "@featra/work-format/evidence-ladder";

export const EVIDENCE_COPY = {
  ladder: "Evidence",
  /** After a step's name, for a screen reader: whether the card holds it. */
  yes: ": yes",
  no: ": no",
  /** A Work row's ladder, as a screen reader hears it: each step reached, in order, and the proven count. */
  rowHeld: (held: readonly LadderStep[], done: number, total: number) =>
    `Evidence: ${held.length ? held.map((s) => LADDER_LABELS[s]).join(", ") : "none"} · ${done} of ${total} proven`,
  /** A Work row's ladder on hover: the highest step, and how many criteria are proven. */
  rowTip: (level: LadderStep | null, done: number, total: number) =>
    `${level ? LADDER_LABELS[level] : "No evidence"} · ${done} of ${total} proven`,
  proven: (done: number, total: number) => `${done} of ${total} proven`,
  /** A criterion ticked with no passing linked test (shown as the ladder's Reported): a claim, not done. */
  reportedTip: "Ticked, with no passing test yet",
  gaps: "Missing evidence",
  /** What a gap whose action sits in the action bar points to. */
  sendBackHint: "Send back to ask for tests.",
  actions: "Actions",
  more: "More",
  moreOf: (id: string) => `More actions for ${id}`,
  abandon: "Abandon…",
} as const;
