/**
 * The card pane's requests as they cross the socket (ADR 0017): the one-field edits the pane sends, and the params of
 * the card methods, read defensively. Kept apart from the view's shapes in card-view-types.ts, which re-exports them.
 */
import { isOneOf, isRecord } from "./utils/guards.ts";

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

const TEXT_FIELDS: readonly CardTextField[] = ["title", "description", "notes"];
const ITEM_FIELDS: readonly CardItemField[] = ["ac", "task"];

const isText = (v: unknown): v is string => typeof v === "string";
const isTextOrNull = (v: unknown): v is string | null => v === null || typeof v === "string";
const isIndex = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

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
