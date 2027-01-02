/**
 * The card pane's shapes (ADR 0017): a card as the pane shows it, and the one-field edits the pane sends. Types and
 * the checks for data that crosses the socket only, so the client can import it without the card parser.
 */
import { normalizeCardChecks, type CardChecks } from "./checks-types.ts";
import { isCiRunOf, isCommitChecksOf, normalizeCardPr, type CardPr } from "./prs-types.ts";
import { normalizeDesignReview, type DesignReviewView } from "./design-review-types.ts";
import { normalizeReviewItems, type KnowledgeReviewItem } from "./knowledge-review-types.ts";
import type { MergedNext } from "./merge-copy.ts";
import { normalizeProofNote, type ProofNote } from "./proof-types.ts";
import {
  AC_PROOFS,
  normalizeGaps,
  normalizeLadder,
  standingOf,
  type AcProof,
  type AcStanding,
  type EvidenceGap,
  type EvidenceLadder,
} from "./evidence-ladder.ts";
import { normalizeFeatureUat, type FeatureUat } from "./uat-types.ts";
import { isOneOf, isRecord } from "./utils/guards.ts";

export type { AcProof } from "./evidence-ladder.ts";

/** A run on this computer (STORY-69): there is no page to link to. */
export const LOCAL_RUN = "local";

/**
 * A proving run Featra keeps and shows for a card whose PR is at `pr`: `local`, a GitHub Actions run in that PR's
 * repository, or a commit's checks page on GitHub (in that repository too, when there is a PR), which a bug's proof
 * from CI links to (STORY-100). Any other link, as an edited card might hold, is refused, so the card never offers it.
 */
export const isRun = (run: unknown, pr: string | null): run is string =>
  run === LOCAL_RUN || isCiRunOf(pr, run) || isCommitChecksOf(pr, run);

export interface CardViewAc {
  text: string;
  done: boolean;
  test: string | null;
  proof: AcProof;
  /** Proven, Reported (ticked with no passing test) or open (STORY-79). */
  standing: AcStanding;
  /** The run that proved it, kept with the proof (STORY-69): a CI run's URL, or `local`; absent when not known. */
  run?: string;
  /** The evidence file linked to it (STORY-72), a path in the card's evidence folder; absent when none is. */
  evidence?: string;
  /** Why Featra has no screenshot for it (STORY-25): the dev server or the page failed; absent otherwise. */
  proofNote?: ProofNote;
}

export interface CardViewTask {
  text: string;
  done: boolean;
}

/** A status or parent the card can be moved to, with how it reads. */
export interface CardOption {
  value: string | null;
  label: string;
}

/** The evidence marks (ADR 0004). */
export interface CardEvidence {
  reported: boolean;
  verified: boolean;
  proven: boolean;
  accepted: boolean;
}

/** One knowledge file a handed-in story changes (STORY-97), and each change as the Accept view lists it. */
export interface KnowledgeGroup {
  /** The file, as the project names it ("NOTES.md"), or "docs/adr/" for new ADRs. */
  file: string;
  changes: { label: string; text: string }[];
}

/** A story under a feature: what the pane lists so each can be opened. */
export interface CardChild {
  id: string;
  title: string;
  status: string;
}

export interface CardView {
  id: string;
  type: "epic" | "feature" | "story" | "bug";
  title: string;
  status: string;
  /** The statuses the rules allow from here, in workflow order, with the current one. */
  statusOptions: CardOption[];
  parent: string | null;
  /** The parents the card can move under; empty when it has none to choose from. */
  parentOptions: CardOption[];
  /** The user story. */
  description: string;
  evidence: CardEvidence;
  /** The evidence ladder the header shows (STORY-79), and what each missing step needs; gaps only in review. */
  ladder: EvidenceLadder;
  gaps: EvidenceGap[];
  acs: CardViewAc[];
  tasks: CardViewTask[];
  notes: string;
  pr: string | null;
  /** A feature's stories, in order, without the Cancelled ones; empty for any other card. */
  stories: CardChild[];
  /** Where the card is read from and written to, as a label. */
  owner: string;
  /** The chat that drafted this feature, while the draft waits on review; absent otherwise (STORY-50 Send back). */
  draftChat?: string;
  /** With `draftChat`: every story under the draft, Cancelled ones too. Reject deletes all of them (STORY-51). */
  draftStories?: number;
  /** A story's checks on this computer (STORY-56): running, the last result and its output; absent when CI runs them. */
  checks?: CardChecks;
  /** A story's PR (STORY-11): its state and checks, and Create PR; absent when GitHub isn't usable for the project. */
  prState?: CardPr;
  /** True on a story waiting in Acceptance, which Accept and Send back apply to (STORY-23); absent otherwise. */
  awaiting?: true;
  /** True on an accepted story still in Acceptance that isn't Verified, which Send back clears (STORY-98). */
  sendBack?: true;
  /**
   * True on a bug or merged story waiting while its feature's branch has no checkout (STORY-98, BUG-135): Accept commits
   * onto that branch.
   */
  acceptOnBranch?: true;
  /**
   * True on a merged story or bug that waits for its move on and has no checkout (BUG-136, BUG-146): its move on is
   * committed onto its feature's branch.
   */
  moveOnBranch?: true;
  /**
   * What the user does next with a merged story that waits for its move on (BUG-136), or with a bug that has no checkout
   * (BUG-146); absent on any other card.
   */
  mergedNext?: MergedNext;
  /** On a story waiting in Acceptance, the knowledge changes its hand-in wrote, by file (STORY-97); absent when none. */
  knowledge?: KnowledgeGroup[];
  /** On a story or bug waiting in Acceptance, its hand-in's changes waiting for review (STORY-98); absent when none. */
  review?: KnowledgeReviewItem[];
  /** On a bug, how many of its hand-in's changes wait for the Inbox, which they reach with STORY-100; absent when none. */
  inboxWaits?: number;
  /** True on an approved feature, which Start can give its branch (STORY-52); absent otherwise. */
  startable?: true;
  /** True on a Verified story in its own worktree, which Merge can merge into its feature (STORY-12); absent otherwise. */
  mergeable?: true;
  /** True on a story that isn't merged or done, which Abandon can end (STORY-58); absent otherwise. */
  abandonable?: true;
  /** True on a story merged into its feature (STORY-12); absent otherwise. */
  merged?: true;
  /** The feature branch a merged story went into (STORY-12), for its card's merged line; absent otherwise. */
  mergedInto?: string;
  /** Whether a story is held back from auto-merge, where Hold applies (STORY-61); absent where it doesn't. */
  held?: boolean;
  /** Why a story didn't merge on its own, while that stands (STORY-60); absent otherwise. */
  notMerged?: string;
  /** True on a story with a worktree in a project that offers Preview (STORY-25); absent otherwise. */
  preview?: true;
  /** True on a story with its own worktree, or a feature in progress, the Browser pane can serve (STORY-74); absent otherwise. */
  browser?: true;
  /** Where the story's design review of its screenshots stands (STORY-73); absent when it has none. */
  designReview?: DesignReviewView;
  /** Where a feature stands at UAT (STORY-93): absent unless it waits at UAT and its Tester has started. */
  uat?: FeatureUat;
  /** Why the card can't be edited here, or null when it can. */
  readOnly: string | null;
  /** True when the copy shown isn't its owner's as it is now (BUG-157): it offers nothing. Absent otherwise. */
  unread?: true;
}

/** How an epic's or feature's status reads. */
export const CONTAINER_STATUS_LABELS: Readonly<Record<string, string>> = {
  draft: "Draft",
  approved: "Approved",
  active: "In progress",
  done: "Done",
  cancelled: "Cancelled",
};

export * from "./card-params.ts";

export type CardUpdateResult = { ok: true; view: CardView } | { ok: false; error: string; view: CardView | null };

const TYPES: readonly CardView["type"][] = ["epic", "feature", "story", "bug"];

const text = (v: unknown) => (typeof v === "string" ? v : "");
const textOrNull = (v: unknown) => (typeof v === "string" ? v : null);
const list = <T>(raw: unknown, item: (r: Record<string, unknown>) => T): T[] =>
  Array.isArray(raw) ? raw.filter(isRecord).map(item) : [];

const option = (r: Record<string, unknown>): CardOption => ({ value: textOrNull(r.value), label: text(r.label) });

const checksOf = (raw: unknown): { checks?: CardChecks } => {
  const checks = normalizeCardChecks(raw);
  return checks ? { checks } : {};
};

const prOf = (raw: unknown): { prState?: CardPr } => {
  const prState = normalizeCardPr(raw);
  return prState ? { prState } : {};
};

/** The Accept view's knowledge changes (STORY-97), when there are any. */
function knowledgeOf(raw: unknown): { knowledge?: KnowledgeGroup[] } {
  const groups = list(raw, (g) => ({
    file: text(g.file),
    changes: list(g.changes, (c) => ({ label: text(c.label), text: text(c.text) })),
  }));
  return groups.length > 0 ? { knowledge: groups } : {};
}

/** The Accept view's changes waiting for review (STORY-98), when there are any. */
function reviewOf(raw: unknown): { review?: KnowledgeReviewItem[] } {
  const items = normalizeReviewItems(raw);
  return items.length > 0 ? { review: items } : {};
}

/** A view's design review as a spread: empty when it has none or it is malformed. */
function designReviewOf(raw: unknown): { designReview?: DesignReviewView } {
  const review = normalizeDesignReview(raw);
  return review ? { designReview: review } : {};
}

/** What to do next with a merged story or a bug, when there is something (BUG-136, BUG-146). */
function mergedNextOf(raw: unknown): { mergedNext?: MergedNext } {
  if (!isRecord(raw) || !isOneOf(["move", "clear", "review"] as const, raw.do) || typeof raw.stage !== "string")
    return {};
  return {
    mergedNext: { do: raw.do, stage: raw.stage, ...(raw.noAccept === true ? { noAccept: true as const } : {}) },
  };
}

function uatViewOf(raw: unknown): { uat?: FeatureUat } {
  const uat = normalizeFeatureUat(raw);
  return uat ? { uat } : {};
}

/** A view from the socket, read defensively; null when there is no card. */
export function normalizeCardView(raw: unknown): CardView | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || !raw.id) return null;
  const ev = isRecord(raw.evidence) ? raw.evidence : {};
  return {
    id: raw.id,
    type: isOneOf(TYPES, raw.type) ? raw.type : "story",
    title: text(raw.title),
    status: text(raw.status),
    statusOptions: list(raw.statusOptions, option),
    parent: textOrNull(raw.parent),
    parentOptions: list(raw.parentOptions, option),
    description: text(raw.description),
    evidence: {
      reported: ev.reported === true,
      verified: ev.verified === true,
      proven: ev.proven === true,
      accepted: ev.accepted === true,
    },
    ladder: normalizeLadder(raw.ladder),
    gaps: normalizeGaps(raw.gaps),
    acs: list(raw.acs, (a) => ({
      text: text(a.text),
      done: a.done === true,
      test: textOrNull(a.test),
      proof: isOneOf(AC_PROOFS, a.proof) ? a.proof : "none",
      standing: standingOf(a.standing),
      ...(isRun(a.run, textOrNull(raw.pr)) ? { run: a.run } : {}),
      ...(typeof a.evidence === "string" && a.evidence ? { evidence: a.evidence } : {}),
      ...normalizeProofNote(a.proofNote),
    })),
    tasks: list(raw.tasks, (t) => ({ text: text(t.text), done: t.done === true })),
    notes: text(raw.notes),
    pr: textOrNull(raw.pr),
    stories: list(raw.stories, (s) => ({ id: text(s.id), title: text(s.title), status: text(s.status) })),
    owner: text(raw.owner),
    readOnly: textOrNull(raw.readOnly),
    ...(typeof raw.draftChat === "string" && raw.draftChat ? { draftChat: raw.draftChat } : {}),
    ...(typeof raw.draftStories === "number" ? { draftStories: raw.draftStories } : {}),
    ...checksOf(raw.checks),
    ...prOf(raw.prState),
    ...(raw.awaiting === true ? { awaiting: true as const } : {}),
    ...(raw.sendBack === true ? { sendBack: true as const } : {}),
    ...(raw.acceptOnBranch === true ? { acceptOnBranch: true as const } : {}),
    ...(raw.moveOnBranch === true ? { moveOnBranch: true as const } : {}),
    ...mergedNextOf(raw.mergedNext),
    ...(raw.unread === true ? { unread: true as const } : {}),
    ...(raw.startable === true ? { startable: true as const } : {}),
    ...(raw.mergeable === true ? { mergeable: true as const } : {}),
    ...(raw.abandonable === true ? { abandonable: true as const } : {}),
    ...(raw.merged === true ? { merged: true as const } : {}),
    ...(raw.preview === true ? { preview: true as const } : {}),
    ...(raw.browser === true ? { browser: true as const } : {}),
    ...designReviewOf(raw.designReview),
    ...knowledgeOf(raw.knowledge),
    ...reviewOf(raw.review),
    ...(typeof raw.inboxWaits === "number" && raw.inboxWaits > 0 ? { inboxWaits: raw.inboxWaits } : {}),
    ...uatViewOf(raw.uat),
    ...(typeof raw.mergedInto === "string" && raw.mergedInto ? { mergedInto: raw.mergedInto } : {}),
    ...(typeof raw.held === "boolean" ? { held: raw.held } : {}),
    ...(typeof raw.notMerged === "string" && raw.notMerged ? { notMerged: raw.notMerged } : {}),
  };
}

export function normalizeCardUpdateResult(raw: unknown): CardUpdateResult {
  const r = isRecord(raw) ? raw : {};
  const view = normalizeCardView(r.view);
  if (r.ok === true && view) return { ok: true, view };
  return { ok: false, error: typeof r.error === "string" && r.error ? r.error : "Something went wrong.", view };
}
