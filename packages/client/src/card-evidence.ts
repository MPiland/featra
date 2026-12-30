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
  /** A Work row's ladder on hover: the highest step, whether it is there without Verified, and the criteria proven. */
  rowTip: (level: LadderStep | null, done: number, total: number, unverified = false) =>
    `${level ? LADDER_LABELS[level] : "No evidence"}${unverified ? ", not verified" : ""} · ${done} of ${total} proven`,
  proven: (done: number, total: number) => `${done} of ${total} proven`,
  gaps: "Missing evidence",
  /** What a gap whose action sits in the action bar points to. */
  sendBackHint: "Send back to ask for tests.",
  cancel: "Cancel",
  /** The question before Mark done anyway (BUG-133), and what comes of it. */
  markDone: (id: string) => ({
    ask: `Mark ${id} done though it isn't verified?`,
    after: "It keeps showing Not verified. If its checks pass on GitHub later, it becomes Verified.",
    go: "Mark done",
  }),
  actions: "Actions",
  more: "More",
  moreOf: (id: string) => `More actions for ${id}`,
  abandon: "Abandon…",
} as const;
