/**
 * The Accept view's review of a hand-in's waiting knowledge changes (STORY-98): what the user has unticked and
 * reworded so far, and the review Accept sends. Every change starts ticked, as handed in. The rules are work-format's
 * (`rewordChange`), so what the view shows is what the server writes.
 */
import {
  fieldText,
  rewordChange,
  unnumbered,
  type KnowledgeChange,
  type KnowledgeReviewItem,
  type ReviewedChange,
} from "@featra/work-format";

/** The user's word on one change so far: kept or not, and the fields as they read now. */
export interface ReviewDraft {
  keep: boolean;
  fields: Readonly<Record<string, string>>;
}

export type ReviewDrafts = Readonly<Record<string, ReviewDraft>>;

/** A change's draft: kept, as handed in, until the user says otherwise. */
export const draftOf = (drafts: ReviewDrafts, id: string): ReviewDraft => drafts[id] ?? { keep: true, fields: {} };

/** The fields of `item` its draft rewords: those that read differently now. */
export function changedFields(item: KnowledgeReviewItem, draft: ReviewDraft): Record<string, string> {
  return Object.fromEntries(
    item.fields.flatMap((f) => {
      const now = draft.fields[f.name];
      return now !== undefined && now !== fieldText(item.change, f.name) ? [[f.name, now]] : [];
    }),
  );
}

/** The change as its draft words it, or as handed in with what is wrong with the wording (shown in its own form). */
export function shownChange(
  item: KnowledgeReviewItem,
  draft: ReviewDraft,
): { change: KnowledgeChange; error: string | null } {
  const fields = changedFields(item, draft);
  if (Object.keys(fields).length === 0) return { change: item.change, error: null };
  const reworded = rewordChange(item.change, fields);
  return reworded.ok
    ? { change: reworded.value, error: null }
    : { change: item.change, error: unnumbered(reworded.error) };
}

/** The review Accept sends: each listed change, kept or not, with only the fields reworded. */
export const reviewOf = (items: readonly KnowledgeReviewItem[], drafts: ReviewDrafts): ReviewedChange[] =>
  items.map((item) => {
    const draft = draftOf(drafts, item.id);
    const fields = changedFields(item, draft);
    return { id: item.id, keep: draft.keep, ...(Object.keys(fields).length > 0 ? { fields } : {}) };
  });

/** The drafts with `id` kept or not. */
export const withKeep = (drafts: ReviewDrafts, id: string, keep: boolean): ReviewDrafts => ({
  ...drafts,
  [id]: { ...draftOf(drafts, id), keep },
});

/** The drafts with field `name` of `id` reading `text`. */
export const withField = (drafts: ReviewDrafts, id: string, name: string, text: string): ReviewDrafts => {
  const draft = draftOf(drafts, id);
  return { ...drafts, [id]: { ...draft, fields: { ...draft.fields, [name]: text } } };
};

/** The drafts with `id`'s rewording undone. */
export const withoutEdits = (drafts: ReviewDrafts, id: string): ReviewDrafts => ({
  ...drafts,
  [id]: { ...draftOf(drafts, id), fields: {} },
});

/** How many of `items` are kept. */
export const keptCount = (items: readonly KnowledgeReviewItem[], drafts: ReviewDrafts): number =>
  items.filter((item) => draftOf(drafts, item.id).keep).length;

/** The list's identity: a new hand-in (other ids) starts the review over. */
export const reviewKey = (items: readonly KnowledgeReviewItem[]): string => items.map((i) => i.id).join(" ");
