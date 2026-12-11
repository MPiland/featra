/**
 * The card pane's shapes (ADR 0017): a card as the pane shows it, and the one-field edits the pane sends. Types and
 * the checks for data that crosses the socket only, so the client can import it without the card parser.
 */
import { normalizeCardChecks, type CardChecks } from "./checks-types.ts";
import { isCiRunOf, normalizeCardPr, type CardPr } from "./prs-types.ts";
import { normalizeDesignReview, type DesignReviewView } from "./design-review-types.ts";
import { normalizeReviewItems, type KnowledgeReviewItem } from "./knowledge-review-types.ts";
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
 * A proving run Featra keeps and shows for a card whose PR is at `pr`: `local`, or a GitHub Actions run in that PR's
 * repository. Any other link, as an edited card might hold, is refused, so the card never offers it to open.
 */
export const isRun = (run: unknown, pr: string | null): run is string => run === LOCAL_RUN || isCiRunOf(pr, run);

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
  /** On a story waiting in Acceptance, the knowledge changes its hand-in wrote, by file (STORY-97); absent when none. */
  knowledge?: KnowledgeGroup[];
  /** On a story or bug waiting in Acceptance, its hand-in's changes waiting for review (STORY-98); absent when none. */
  review?: KnowledgeReviewItem[];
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
}

/** How an epic's or feature's status reads. */
export const CONTAINER_STATUS_LABELS: Readonly<Record<string, string>> = {
  draft: "Draft",
  approved: "Approved",
  active: "In progress",
  done: "Done",
  cancelled: "Cancelled",
};

/** Fields edited as text: the whole field, or one AC or task by its index. */
export type CardTextField = "title" | "description" | "notes";
export type CardItemField = "ac" | "task";

/**
 * One change from the pane. `from` is the value the pane showed: when the owner's copy has another value now, the
 * edit is refused rather than written over it.
 */
export type CardEdit =
  | { field: CardTextField; from: string; to: string }
  | { field: CardItemField; index: number; from: string; to: string }
  | { field: "status"; from: string; to: string }
  | { field: "parent"; from: string | null; to: string | null };

export type CardUpdateResult = { ok: true; view: CardView } | { ok: false; error: string; view: CardView | null };

const TEXT_FIELDS: readonly CardTextField[] = ["title", "description", "notes"];
const ITEM_FIELDS: readonly CardItemField[] = ["ac", "task"];
const TYPES: readonly CardView["type"][] = ["epic", "feature", "story", "bug"];

const text = (v: unknown) => (typeof v === "string" ? v : "");
const textOrNull = (v: unknown) => (typeof v === "string" ? v : null);
const isText = (v: unknown): v is string => typeof v === "string";
const isTextOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";
const isIndex = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const list = <T>(raw: unknown, item: (r: Record<string, unknown>) => T): T[] =>
  Array.isArray(raw) ? raw.filter(isRecord).map(item) : [];

/** A `CardEdit` read from the socket, or null when it isn't one. */
export function parseCardEdit(raw: unknown): CardEdit | null {
  if (!isRecord(raw)) return null;
  const { field, from, to } = raw;
  if (isOneOf(TEXT_FIELDS, field) && isText(from) && isText(to)) return { field, from, to };
  if (isOneOf(ITEM_FIELDS, field) && isIndex(raw.index) && isText(from) && isText(to))
    return { field, index: raw.index, from, to };
  if (field === "status" && isText(from) && isText(to)) return { field, from, to };
  if (field === "parent" && isTextOrNull(from) && isTextOrNull(to)) return { field, from, to };
  return null;
}

/** The `{ dir, id }` params of `card.watch`, or null. */
export function cardParams(params: unknown): { dir: string; id: string } | null {
  if (!isRecord(params) || typeof params.dir !== "string" || !params.dir) return null;
  return typeof params.id === "string" && params.id ? { dir: params.dir, id: params.id } : null;
}

/** The `{ dir, id, held }` params of `story.hold`, or null. */
export function holdParams(params: unknown): { dir: string; id: string; held: boolean } | null {
  const p = cardParams(params);
  return p && isRecord(params) && typeof params.held === "boolean" ? { ...p, held: params.held } : null;
}

/** The `{ dir, id, edit }` params of `card.update`, or null. */
export function cardUpdateParams(params: unknown): { dir: string; id: string; edit: CardEdit } | null {
  const p = cardParams(params);
  const edit = isRecord(params) ? parseCardEdit(params.edit) : null;
  return p && edit ? { ...p, edit } : null;
}

/** The `{ dir, id, reason }` params of `draft.sendBack`, or null. An empty reason is the method's to refuse. */
export function sendBackParams(params: unknown): { dir: string; id: string; reason: string } | null {
  const p = cardParams(params);
  return p && isRecord(params) && typeof params.reason === "string" ? { ...p, reason: params.reason } : null;
}

/** The `{ dir, id, reason, addCriterion }` params of `story.sendBack`, or null. An empty reason is the method's to refuse. */
export function storySendBackParams(
  params: unknown,
): { dir: string; id: string; reason: string; addCriterion: boolean } | null {
  const p = sendBackParams(params);
  return p && isRecord(params) ? { ...p, addCriterion: params.addCriterion === true } : null;
}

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
    ...(raw.startable === true ? { startable: true as const } : {}),
    ...(raw.mergeable === true ? { mergeable: true as const } : {}),
    ...(raw.abandonable === true ? { abandonable: true as const } : {}),
    ...(raw.merged === true ? { merged: true as const } : {}),
    ...(raw.preview === true ? { preview: true as const } : {}),
    ...(raw.browser === true ? { browser: true as const } : {}),
    ...designReviewOf(raw.designReview),
    ...knowledgeOf(raw.knowledge),
    ...reviewOf(raw.review),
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
