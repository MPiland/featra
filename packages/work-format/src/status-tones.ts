/**
 * The tone map (ADR 0054, STORY-79): every status colour in the app means one thing, and each meaning has its own
 * colour token. A stage, a PR, its checks, a criterion's proof and the evidence ladder all say how they stand through
 * these tones, never through a colour of their own. Client-safe: no card parser.
 */
import type { AcProof, AcStanding, EvidenceLadder, LadderStep } from "./evidence-ladder.ts";
import type { PrChecks, PrState } from "./prs-types.ts";
import type { Tone } from "./work-list-types.ts";

/** A stage's tones, plus attention (a claim or a gap the user should look at) and failed (something broke). */
export type StatusTone = Tone | "attention" | "failed";
export const STATUS_TONES: readonly StatusTone[] = [
  "done",
  "review",
  "active",
  "attention",
  "failed",
  "idle",
  "cancelled",
];

/** Each tone's colour token in tokens.css, and what it means: no token stands for two tones. */
export const TONE_COLOURS: Readonly<Record<StatusTone, `--${string}`>> = {
  done: "--ok",
  review: "--pur",
  active: "--active",
  attention: "--warn",
  failed: "--bad",
  idle: "--tx3",
  cancelled: "--cancel",
};

export const TONE_MEANINGS: Readonly<Record<StatusTone, string>> = {
  done: "Finished, passed or held: nothing left to do.",
  review: "Waiting on a review.",
  active: "Work or a run in progress.",
  attention: "Unchecked or missing: worth a look.",
  failed: "Something failed.",
  idle: "Not started, or nothing known yet.",
  cancelled: "Ended without finishing.",
};

const PR_STATE_TONES: Readonly<Record<PrState, StatusTone>> = {
  open: "active",
  draft: "idle",
  merged: "done",
  closed: "cancelled",
};
export const prStateTone = (state: PrState): StatusTone => PR_STATE_TONES[state];

const PR_CHECKS_TONES: Readonly<Record<PrChecks, StatusTone>> = {
  passing: "done",
  failing: "failed",
  pending: "active",
  none: "idle",
};
export const prChecksTone = (checks: PrChecks): StatusTone => PR_CHECKS_TONES[checks];

const PROOF_TONES: Readonly<Record<AcProof, StatusTone>> = {
  passed: "done",
  failed: "failed",
  missing: "attention",
  linked: "idle",
  none: "idle",
};
export const proofTone = (proof: AcProof): StatusTone => PROOF_TONES[proof];

const STANDING_TONES: Readonly<Record<AcStanding, StatusTone>> = {
  proven: "done",
  reported: "attention",
  open: "idle",
};
export const standingTone = (standing: AcStanding): StatusTone => STANDING_TONES[standing];

/** A ladder step's tone: idle when not held; Reported alone is a claim (attention); any step past it is done. */
export function stepTone(ladder: EvidenceLadder, step: LadderStep): StatusTone {
  if (!ladder.steps.find((s) => s.step === step)?.held) return "idle";
  return step === "reported" && ladder.level === "reported" ? "attention" : "done";
}
