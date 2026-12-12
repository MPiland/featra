/**
 * The shapes of a knowledge review at Accept (STORY-98, ADR 0067) as they cross the socket, and the check for them.
 * Types and shape checks only, as card-view-types.ts imports them and the sandboxed preload bundles that: the rules are
 * in knowledge-review.ts.
 */
import type { KnowledgeChange } from "./knowledge-change.ts";
import { isRecord } from "./utils/guards.ts";

/** One field of a change that can be reworded: its name in the change, what the field is called, and whether it is long. */
export interface ReviewField {
  name: string;
  label: string;
  long: boolean;
}

/** What the Accept view lists for one waiting change: its id, the change and the fields that can be reworded. */
export interface KnowledgeReviewItem {
  id: string;
  change: KnowledgeChange;
  fields: ReviewField[];
  /** Why the Inbox's Approve didn't write it: it no longer fits its file (STORY-99). */
  problem?: string;
}

/** The user's word on one waiting change: keep it or not, and its rewording, field by field (only those changed). */
export interface ReviewedChange {
  id: string;
  keep: boolean;
  fields?: Record<string, string>;
}

/** The text fields each kind of change has, by which a change sent over the socket is told apart. */
const TEXT_FIELDS: Record<KnowledgeChange["kind"], readonly string[]> = {
  term: ["term", "definition"],
  note: ["topic", "note"],
  decision: ["decision", "why"],
  question: ["question", "context"],
  answer: ["question", "answer", "why"],
  adr: ["title", "context", "decision", "consequences"],
  remove: ["file", "entry"],
};

const isKind = (kind: unknown): kind is KnowledgeChange["kind"] => typeof kind === "string" && kind in TEXT_FIELDS;

/** Whether `raw` has a knowledge change's shape: its kind and that kind's text fields. */
function isChangeShape(raw: unknown): raw is KnowledgeChange {
  if (!isRecord(raw) || !isKind(raw.kind)) return false;
  if (raw.kind === "decision" && !(Array.isArray(raw.rejected) && raw.rejected.every((r) => typeof r === "string")))
    return false;
  return TEXT_FIELDS[raw.kind].every((name) => typeof raw[name] === "string");
}

const fieldOf = (raw: unknown): ReviewField[] =>
  isRecord(raw) && typeof raw.name === "string" && typeof raw.label === "string"
    ? [{ name: raw.name, label: raw.label, long: raw.long === true }]
    : [];

/** The Accept view's waiting changes as the server sent them: each one with a change's shape, with its fields. */
export function normalizeReviewItems(raw: unknown): KnowledgeReviewItem[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[]).flatMap((item) => {
    if (!isRecord(item) || typeof item.id !== "string" || !isChangeShape(item.change)) return [];
    const fields = Array.isArray(item.fields) ? (item.fields as unknown[]).flatMap(fieldOf) : [];
    const problem = typeof item.problem === "string" && item.problem ? { problem: item.problem } : {};
    return [{ id: item.id, change: item.change, fields, ...problem }];
  });
}
