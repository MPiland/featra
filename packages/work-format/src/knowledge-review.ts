/**
 * Reviewing a hand-in's changes when the story or bug is accepted (STORY-98, ADR 0067): under Propose edits they wait
 * on the card, and the Accept view lists each one ticked. The user may untick one, or reword it in place; accepting
 * writes the ticked ones as reworded. A rewording changes only a change's own wording, never the file or the entry it
 * names, and is read by the same rules as a session's input, so no marker or other path gets in. STORY-99's Inbox uses
 * the same list and the same rules. Pure.
 */
import { changeId, changeName, parseChange, type KnowledgeChange } from "./knowledge-change.ts";
import type { KnowledgeReviewItem, ReviewedChange, ReviewField } from "./knowledge-review-types.ts";
import {
  describeChange,
  handInOf,
  KNOWLEDGE_FILE_ORDER,
  type StoredChange,
  type StoredHandIn,
} from "./knowledge-card.ts";
import type { Card } from "./types.ts";
import type { Parsed } from "./knowledge-log.ts";
import { assertNever, isRecord } from "./utils/guards.ts";

export const KNOWLEDGE_REVIEW_COPY = {
  heading: "Proposed knowledge changes",
  keep: (name: string) => `Keep ${name}`,
  edit: "Edit",
  editOf: (name: string) => `Edit ${name}`,
  done: "Done",
  reset: "Undo edits",
  kept: (kept: number, total: number) => `${kept} of ${total} kept`,
  /** A change the Inbox's Approve couldn't write (STORY-99), before why. */
  notFit: "Doesn't fit:",
} as const;

export const KNOWLEDGE_REVIEW_MESSAGES = {
  stale: "The knowledge changes changed since they were listed. Look them over again.",
  shape: "The review must list each waiting knowledge change once, with whether to keep it.",
  field: (name: string, field: string) => `"${name}" has no "${field}" to reword.`,
  noFit: (problems: string[]) => `Not accepted: a knowledge change no longer fits. ${problems.join(" ")}`,
  wording: (problem: string) => `Not accepted. ${problem}`,
  needed: "Review the knowledge changes in the card first.",
  taken: (name: string, file: string) => `Not accepted: ${file} already has "${name}". Give it another name.`,
} as const;

const field = (name: string, label: string, long = false): ReviewField => ({ name, label, long });
const LONG = true;

/** The fields of `change` the user may reword: its wording, never the entry, file or decision it names. */
export function reviewFields(change: KnowledgeChange): ReviewField[] {
  switch (change.kind) {
    case "term":
      return [...(change.fix ? [] : [field("term", "Term")]), field("definition", "Definition")];
    case "note":
      return [...(change.fix ? [] : [field("topic", "Topic")]), field("note", "Note")];
    case "decision":
      return [field("decision", "Decision"), field("why", "Why")];
    case "question":
      return [field("question", "Question"), field("context", "Context")];
    case "answer":
      return [field("answer", "Answer"), field("why", "Why")];
    case "adr":
      return [
        field("title", "Title"),
        field("context", "Context", LONG),
        field("decision", "Decision", LONG),
        field("consequences", "Consequences", LONG),
      ];
    case "remove":
      return [];
    default:
      return assertNever(change);
  }
}

/** A field's text in `change`, "" when it has none. */
export const fieldText = (change: KnowledgeChange, name: string): string => {
  const value: unknown = Object.entries(change).find(([key]) => key === name)?.[1];
  return typeof value === "string" ? value : "";
};

/** The waiting changes as the Accept view and the Inbox list them, each with why it wasn't written when it wasn't. */
export const reviewItems = (pending: readonly StoredChange[]): KnowledgeReviewItem[] =>
  pending.map((p) => ({
    id: p.id,
    change: p.change,
    fields: reviewFields(p.change),
    ...(p.problem ? { problem: p.problem } : {}),
  }));

/** A problem with one change, without the "Change n: " a list's problem starts with: the form shows it by the change. */
export const unnumbered = (problem: string): string => problem.replace(/^Change \d+: /, "");

/**
 * Whether knowledge changes wait on `card` for the user's review at its Accept. Ones marked for the Inbox (STORY-99)
 * don't: they are reviewed there once the work is finished, so they hold nothing back.
 */
export function reviewWaits(card: Pick<Card, "extra">): boolean {
  const stored = handInOf(card);
  return stored !== null && stored.pending.length > 0 && stored.inbox !== true;
}

/** A term's or note's kind and name, whatever its case: what its file already having it is judged by. */
const named = (c: KnowledgeChange) => `${c.kind}:${changeName(c).toLowerCase()}`;

/**
 * The kept terms and notes that `already` left out because the review renamed them to a name their file already has:
 * none may be, or the Accept would drop them unseen. One handed in under that name is left out as before.
 */
export function renamedOnto(pending: readonly StoredChange[], already: readonly KnowledgeChange[]): KnowledgeChange[] {
  const handed = new Set(pending.map((p) => named(p.change)));
  return already.filter((c) => (c.kind === "term" || c.kind === "note") && c.fix !== true && !handed.has(named(c)));
}

/** `change` reworded by `fields`, read as a session's input is (`n` names it in a problem), or what is wrong. */
export function rewordChange(
  change: KnowledgeChange,
  fields: Readonly<Record<string, string>>,
  n = 1,
): Parsed<KnowledgeChange> {
  const allowed = new Set(reviewFields(change).map((f) => f.name));
  const stray = Object.keys(fields).find((name) => !allowed.has(name));
  if (stray !== undefined) return { ok: false, error: KNOWLEDGE_REVIEW_MESSAGES.field(changeName(change), stray) };
  return parseChange({ ...change, ...fields }, n);
}

/**
 * `problems` from reading or applying `changes` ("Change 2: ..."), each naming its change by what it is called
 * instead, as the Accept view lists them by file rather than in order.
 */
export const namedProblems = (problems: readonly string[], changes: readonly KnowledgeChange[]): string[] =>
  problems.map((p) =>
    p.replace(/^Change (\d+): /, (whole, n: string) => {
      const change = changes[Number(n) - 1];
      return change ? `"${changeName(change)}": ` : whole;
    }),
  );

/** The review as the client sent it, or null when it isn't one. */
function parseReviewList(raw: unknown): ReviewedChange[] | null {
  if (!Array.isArray(raw)) return null;
  const out: ReviewedChange[] = [];
  for (const item of raw as unknown[]) {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.keep !== "boolean") return null;
    const fields = item.fields;
    if (fields === undefined) {
      out.push({ id: item.id, keep: item.keep });
      continue;
    }
    if (!isRecord(fields)) return null;
    const words = Object.entries(fields).filter((e): e is [string, string] => typeof e[1] === "string");
    if (words.length !== Object.keys(fields).length) return null;
    out.push({ id: item.id, keep: item.keep, fields: Object.fromEntries(words) });
  }
  return out;
}

/**
 * The waiting changes the review keeps, in their order, each as reworded with the id it waited under. A review must
 * name every waiting change once, so none is ever written unseen; with none, it is refused while any wait.
 */
export function reviewedPending(pending: readonly StoredChange[], raw: unknown): Parsed<StoredChange[]> {
  if (pending.length === 0) return { ok: true, value: [] };
  if (raw === undefined || raw === null) return { ok: false, error: KNOWLEDGE_REVIEW_MESSAGES.needed };
  const review = parseReviewList(raw);
  if (review === null) return { ok: false, error: KNOWLEDGE_REVIEW_MESSAGES.shape };
  const byId = new Map(review.map((r) => [r.id, r]));
  if (byId.size !== review.length || review.length !== pending.length || pending.some((p) => !byId.has(p.id)))
    return { ok: false, error: KNOWLEDGE_REVIEW_MESSAGES.stale };
  const kept: StoredChange[] = [];
  for (const p of pending) {
    const word = byId.get(p.id);
    if (!word?.keep) continue;
    const change = word.fields ? rewordChange(p.change, word.fields) : { ok: true as const, value: p.change };
    if (!change.ok)
      return {
        ok: false,
        error: KNOWLEDGE_REVIEW_MESSAGES.wording(namedProblems([change.error], [p.change])[0] ?? ""),
      };
    kept.push({ id: p.id, change: change.value, markers: [] });
  }
  return { ok: true, value: kept };
}

/**
 * The changes to write on accept: the waiting ones the review keeps, in their order, each as reworded. An Accept with
 * no review is refused while any wait (a Work row's or a chat's opens the card instead).
 */
export function reviewedChanges(pending: readonly StoredChange[], raw: unknown): Parsed<KnowledgeChange[]> {
  const kept = reviewedPending(pending, raw);
  return kept.ok ? { ok: true, value: kept.value.map((k) => k.change) } : kept;
}

/**
 * The part of review `raw`, of the changes `listed` on the folder's card, that is about those still `waiting` once it is
 * joined with the feature's, where an earlier review was saved already (BUG-149).
 */
export function reviewLeft(raw: unknown, listed: readonly StoredChange[], waiting: readonly StoredChange[]): unknown {
  if (!Array.isArray(raw)) return raw;
  const over = new Set(listed.filter((c) => !waiting.some((w) => w.id === c.id)).map((c) => c.id));
  return (raw as unknown[]).filter((r) => !isRecord(r) || typeof r.id !== "string" || !over.has(r.id));
}

/**
 * Whether `stored`, the feature's hand-in, is as review `raw` of the `listed` changes says, for those of them that no
 * longer wait there under their own id: each one kept was written, or waits as reworded with why it doesn't fit, and no
 * other was.
 */
export function reviewStands(raw: unknown, listed: readonly StoredChange[], stored: StoredHandIn): boolean {
  const kept = reviewedPending(listed, raw);
  if (!kept.ok) return false;
  const written = new Set([...stored.applied, ...stored.written.map((w) => changeId(w.change))]);
  const unfit = new Set(stored.pending.filter((p) => p.problem !== undefined).map((p) => p.id));
  return listed
    .filter((c) => !stored.pending.some((p) => p.id === c.id))
    .every((c) => {
      const as = kept.value.find((k) => k.id === c.id);
      if (!as) return !written.has(changeId(c.change));
      return written.has(changeId(as.change)) || unfit.has(changeId(as.change));
    });
}

/** The file a waiting change is listed under: the first it touches. */
export const reviewFile = (change: KnowledgeChange): string => describeChange(change)[0]?.file ?? "";

/** The waiting changes by the file each is listed under, in the order the Accept view lists files. */
export function reviewGroups<T extends { change: KnowledgeChange }>(
  items: readonly T[],
): { file: string; items: T[] }[] {
  return KNOWLEDGE_FILE_ORDER.flatMap((file) => {
    const mine = items.filter((item) => reviewFile(item.change) === file);
    return mine.length > 0 ? [{ file, items: mine }] : [];
  });
}

/** The card's changes waiting for review, as the Accept view lists them: null when none wait. */
export const acceptReview = (card: Pick<Card, "extra">): KnowledgeReviewItem[] | null =>
  reviewWaits(card) ? reviewItems(handInOf(card)?.pending ?? []) : null;
