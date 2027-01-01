/**
 * The evidence ladder as a card shows it (ADR 0004, ADR 0054, STORY-79): its four steps and the highest one held, each
 * criterion's standing, and what is missing for the next step with the action that supplies it. Computed on the server
 * from the card's evidence; the client only draws it. Types, copy and the checks for data that crosses the socket, so
 * the client can import it without the card parser.
 */
import type { CardChecks } from "./checks-types.ts";
import type { CardPr } from "./prs-types.ts";
import { isOneOf, isRecord } from "./utils/guards.ts";

export type LadderStep = "reported" | "verified" | "proven" | "accepted";
export const LADDER_STEPS: readonly LadderStep[] = ["reported", "verified", "proven", "accepted"];
export const LADDER_LABELS: Readonly<Record<LadderStep, string>> = {
  reported: "Reported",
  verified: "Verified",
  proven: "Proven",
  accepted: "Accepted",
};

/**
 * What each evidence word means (STORY-81, ADR 0004): one definition per word, the tooltip wherever the word shows, so
 * a builder who isn't an engineer can tell Verified from Proven.
 */
export const EVIDENCE_WORDS = {
  Reported: "Claimed done, by a tick or an agent's report. No passing test backs it yet.",
  Verified: "The PR's checks passed.",
  Proven: "Its linked test passed, so the criterion is shown to work.",
  Accepted: "You reviewed it and signed it off.",
  Held: "Kept from merging on its own. You merge it when you're ready.",
  Merged: "Its work is in the feature now.",
} as const;

export type EvidenceWord = keyof typeof EVIDENCE_WORDS;

/** The definition of `word` when it is an evidence word, else null. */
const MEANINGS: ReadonlyMap<string, string> = new Map(Object.entries(EVIDENCE_WORDS));
export const evidenceMeaning = (word: string): string | null => MEANINGS.get(word) ?? null;

/** The evidence marks (ADR 0004): each step, held or not. */
export type LadderMarks = Readonly<Record<LadderStep, boolean>>;

/**
 * What is known about an AC's proof: its linked test passed or failed, CI's report doesn't have it (STORY-57), a test
 * is linked but hasn't run, or none is.
 */
export type AcProof = "passed" | "failed" | "missing" | "linked" | "none";
export const AC_PROOFS: readonly AcProof[] = ["passed", "failed", "missing", "linked", "none"];

export interface EvidenceLadder {
  /** The highest step the card holds, or null when it holds none. */
  level: LadderStep | null;
  /** Every step in order, and whether the card has reached it (`stepsTo`). */
  steps: { step: LadderStep; held: boolean }[];
  /** How many criteria are proven, of how many. */
  proven: { done: number; total: number };
  /** Further on than Verified while its card says "Not verified" (`saysNotVerified`): Verified reads as not reached. */
  unverified?: true;
}

type ProvenCount = EvidenceLadder["proven"];
const provenCount = (proofs: readonly AcProof[]): ProvenCount => ({
  done: proofs.filter((p) => p === "passed").length,
  total: proofs.length,
});

/**
 * Whether a criterion lacks a passing test. The one rule for the sentence "Not proven" (`evidenceGaps`) and for an empty
 * Proven among the steps, so the two and the count can't disagree (BUG-154, the user's decision). None lacks one on a
 * card without criteria.
 */
const lacksProof = ({ done, total }: ProvenCount): boolean => done < total;

/**
 * Every step, each reached when it is at or below `level`, but for a Verified below it that is `unverified`, and a
 * Proven below it that `proven` says isn't. A level up to Verified says by itself whether the card is.
 */
function stepsTo(level: LadderStep | null, unverified: boolean, proven: ProvenCount): Omit<EvidenceLadder, "level"> {
  const top = level === null ? -1 : LADDER_STEPS.indexOf(level);
  const noVerified = unverified && top > LADDER_STEPS.indexOf("verified");
  const empty = (step: LadderStep) =>
    (step === "verified" && noVerified) || (step === "proven" && step !== level && lacksProof(proven));
  const steps = LADDER_STEPS.map((step, i) => ({ step, held: i <= top && !empty(step) }));
  return noVerified ? { steps, unverified: true, proven } : { steps, proven };
}

/**
 * The ladder of a card with these marks and these criteria's proofs. The ladder is cumulative (ADR 0054): a card
 * Verified, Proven or Accepted has reached every step below it, even one whose own mark it lacks (a stage the user moved
 * isn't Reported, but a Verified card has passed that step). Except for a Verified that the card says it lacks
 * (`unverified`, from `saysNotVerified`), and a Proven while a criterion has no passing test.
 */
export function evidenceLadder(marks: LadderMarks, proofs: readonly AcProof[], unverified = false): EvidenceLadder {
  const level = LADDER_STEPS.findLast((step) => marks[step]) ?? null;
  return { level, ...stepsTo(level, unverified && !marks.verified, provenCount(proofs)) };
}

/** What tells whether a card says "Not verified": all of it is on the card, so its Work row knows it too. */
export interface VerifiedFacts {
  type: "epic" | "feature" | "story" | "bug";
  /**
   * In a review stage (In Review, Acceptance), the only time gaps are said; or accepted and merged in a project whose
   * only active stage is the last one before Done, so that its card says what it waits for (`verifiedFacts`).
   */
  inReview: boolean;
  marks: LadderMarks;
  /** Why it wasn't Verified when the user marked it done anyway (BUG-133): its card keeps saying so. */
  doneAnyway?: string | null;
}

/**
 * Whether a card says "Not verified", whatever the reason: a story or bug in review without the mark, or one marked done
 * anyway. The one rule for that sentence (`evidenceGaps`) and for an empty Verified among the steps (`evidenceLadder`),
 * so the two can't disagree (BUG-140, the user's decision).
 */
export const saysNotVerified = ({ type, inReview, marks, doneAnyway }: VerifiedFacts): boolean =>
  !!doneAnyway || ((type === "story" || type === "bug") && inReview && !marks.verified);

/**
 * Where a criterion stands: proven by its passing linked test, reported (ticked, with no passing test: a claim the
 * card can't check, whoever ticked it), or open.
 */
export type AcStanding = "proven" | "reported" | "open";
export const AC_STANDINGS: readonly AcStanding[] = ["proven", "reported", "open"];

export function acStanding(done: boolean, proof: AcProof): AcStanding {
  if (proof === "passed") return "proven";
  return done ? "reported" : "open";
}

/** The actions a gap can offer: each is one the card already has elsewhere (checks, PR, acceptance). */
export type GapAction = "run-checks" | "create-pr" | "accept" | "send-back" | "mark-done";
export const GAP_ACTIONS: readonly GapAction[] = ["run-checks", "create-pr", "accept", "send-back", "mark-done"];

/** A step the card doesn't hold yet: what is missing, in one sentence, and the action that supplies it, if any. */
export interface EvidenceGap {
  step: LadderStep;
  text: string;
  action: GapAction | null;
}

export const GAP_COPY = {
  checksRunning: "Not verified: checks are running.",
  checksIdle: (why: string) => `Not verified: ${why.trim().replace(/\.+$/, "")}.`,
  checksFailed: "Not verified: the last checks failed.",
  /** Its last checks passed in the folder that outlived its merge, on other work (BUG-145). */
  checksUncounted: "Not verified: what was merged hasn't passed its checks.",
  checksNotRun: "Not verified: checks haven't run.",
  noPr: "Not verified: there's no PR yet.",
  prElsewhere: "Not verified: the PR was merged into another branch.",
  prClosed: "Not verified: the PR was closed.",
  prOpening: "Not verified: the PR is opening.",
  prFailing: "Not verified: the PR's checks failed.",
  prPending: "Not verified: the PR's checks are running.",
  prPassing: "Not verified yet: the PR's checks passed and are being recorded.",
  prUnread: "Not verified: the PR's checks haven't been read from GitHub yet.",
  noCi: "Not verified: no checks have passed.",
  /** After why it isn't verified, once the user finished it without (BUG-133). */
  doneAnyway: "You marked it done anyway.",
  notProven: (parts: string) => `Not proven: ${parts}.`,
  proofParts: {
    failed: (n: number) => `${n} failed`,
    missing: (n: number) => `${n} not in CI's report`,
    linked: (n: number) => `${n} not run yet`,
    none: (n: number) => `${n} with no linked test`,
  },
  notAccepted: "Not accepted: it waits on your Accept.",
  actions: {
    "run-checks": "Run checks",
    "create-pr": "Create PR",
    accept: "Accept",
    "send-back": "Send back",
    "mark-done": "Mark done anyway",
  },
} as const;

/** What the gaps are worked out from: the card's kind, whether it is in review, its marks, its proofs and checks. */
export interface GapFacts extends VerifiedFacts {
  proofs: readonly AcProof[];
  /** Its checks on this computer (local mode); absent when CI runs them. */
  checks?: CardChecks;
  prState?: CardPr;
  /** Its card names a PR, whether or not GitHub could be read. */
  hasPr?: boolean;
  awaiting: boolean;
  /** Send back is open to it (waiting on the user, no design review pending): the Proven gap can point to it. */
  canSendBack?: boolean;
  /** The card can't be edited where it is (read-only): its gaps still say what is missing, but offer no action... */
  readOnly?: boolean;
  /** ...but these, which act on its branch wherever it is: a bug's checks and its Accept there (STORY-100). */
  still?: readonly GapAction[];
}

const gap = (text: string, action: GapAction | null = null): EvidenceGap => ({ step: "verified", text, action });

function verifiedGap({ checks, prState, hasPr }: GapFacts): EvidenceGap {
  if (checks) {
    if (checks.running) return gap(GAP_COPY.checksRunning);
    if (checks.idle) return gap(GAP_COPY.checksIdle(checks.idle));
    const passed = checks.last?.passed && checks.uncounted ? GAP_COPY.checksUncounted : GAP_COPY.checksFailed;
    return gap(checks.last ? passed : GAP_COPY.checksNotRun, "run-checks");
  }
  if (prState?.opening) return gap(GAP_COPY.prOpening);
  if (prState?.create) {
    const lacks = prState.status?.state === "closed" ? GAP_COPY.prClosed : GAP_COPY.noPr;
    return gap(prState.elsewhere ? GAP_COPY.prElsewhere : lacks, "create-pr");
  }
  if (prState?.status?.checks === "failing") return gap(GAP_COPY.prFailing);
  if (prState?.status?.checks === "pending") return gap(GAP_COPY.prPending);
  if (prState?.status?.checks === "passing") return gap(GAP_COPY.prPassing);
  return gap(hasPr && !prState?.status ? GAP_COPY.prUnread : GAP_COPY.noCi);
}

const PROOF_ORDER = ["failed", "missing", "linked", "none"] as const;

function provenGap(f: GapFacts): EvidenceGap {
  const parts = PROOF_ORDER.map((p) => [p, f.proofs.filter((x) => x === p).length] as const)
    .filter(([, n]) => n > 0)
    .map(([p, n]) => GAP_COPY.proofParts[p](n));
  const runnable = f.proofs.some((p) => p !== "passed" && p !== "none");
  const idle = f.checks && !f.checks.running && !f.checks.idle;
  const action: GapAction | null = idle && runnable ? "run-checks" : f.canSendBack ? "send-back" : null;
  return { step: "proven", text: GAP_COPY.notProven(parts.join(", ")), action };
}

/**
 * What a story or bug in review is missing on the ladder, step by step: Verified (its checks), Proven (its criteria
 * without a passing test) and Accepted (while it waits on the user). Reported isn't asked for: it is an agent's word.
 * A run-checks action never comes twice; the first gap that offers it keeps it. A read-only card's gaps offer none but
 * those it `still` has. A story the user marked done anyway says that and why, with nothing left to do.
 */
export function evidenceGaps(f: GapFacts): EvidenceGap[] {
  if (f.doneAnyway) return [gap(`${GAP_COPY.checksIdle(f.doneAnyway)} ${GAP_COPY.doneAnyway}`)];
  if ((f.type !== "story" && f.type !== "bug") || !f.inReview) return [];
  const gaps: EvidenceGap[] = [];
  if (saysNotVerified(f)) gaps.push(verifiedGap(f));
  if (!f.marks.proven && lacksProof(provenCount(f.proofs))) gaps.push(provenGap(f));
  if (!f.marks.accepted && f.awaiting) gaps.push({ step: "accepted", text: GAP_COPY.notAccepted, action: "accept" });
  const runs = gaps.findIndex((g) => g.action === "run-checks");
  const held = (a: GapAction | null) => f.readOnly && !(a !== null && f.still?.includes(a));
  for (const [i, g] of gaps.entries()) if (held(g.action) || (g.action === "run-checks" && i !== runs)) g.action = null;
  return gaps;
}

// Checks for the client: the ladder and gaps cross the socket, so each is read defensively.
const count = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : 0);

/** A ladder read from the socket; with none, a ladder that holds nothing. */
export function normalizeLadder(raw: unknown): EvidenceLadder {
  const r = isRecord(raw) ? raw : {};
  const held = new Set<LadderStep>(
    (Array.isArray(r.steps) ? r.steps : [])
      .filter(isRecord)
      .flatMap((s) => (s.held === true && isOneOf(LADDER_STEPS, s.step) ? [s.step] : [])),
  );
  const level = isOneOf(LADDER_STEPS, r.level) && held.has(r.level) ? r.level : null;
  const proven = isRecord(r.proven) ? r.proven : {};
  const counted = { done: count(proven.done), total: count(proven.total) };
  return { level, ...stepsTo(level, r.unverified === true && level !== "verified", counted) };
}

export function normalizeGaps(raw: unknown): EvidenceGap[] {
  return (Array.isArray(raw) ? raw : []).filter(isRecord).flatMap((g): EvidenceGap[] => {
    if (!isOneOf(LADDER_STEPS, g.step) || typeof g.text !== "string" || !g.text) return [];
    return [{ step: g.step, text: g.text, action: isOneOf(GAP_ACTIONS, g.action) ? g.action : null }];
  });
}

export const standingOf = (raw: unknown): AcStanding => (isOneOf(AC_STANDINGS, raw) ? raw : "open");
