/**
 * The comments on changed lines in a chat's unsent draft (STORY-101, ADR 0079): items beside its annotations and files,
 * added in the Changes pane and edited there or in the message box. Each keeps what its lines are found again by.
 */
import type { PatchHunk } from "@featra/work-format/folder-changes";
import { placeLines, sameNear, type Near, type Placed } from "@featra/work-format/line-comment-place";
import { commentCode, LINE_COMMENT_COPY, shortWhere, type LineComment } from "@featra/work-format/line-comments";
import type { ComposerDraft } from "./annotation-draft.ts";

export interface DraftComment extends LineComment {
  /** Its own in the window: its number is its place among the draft's. */
  key: string;
  near: Near;
}

/** A comment the user is still writing: kept apart from the draft, so nothing sends or discards it. */
export type CommentNote = Omit<DraftComment, "key" | "now">;

let added = 0;

export const addComment = (draft: ComposerDraft, comment: Omit<DraftComment, "key">): ComposerDraft => ({
  ...draft,
  comments: [...(draft.comments ?? []), { ...comment, key: `comment-${(added += 1)}` }],
});

/** The draft with its comments as `change` gives them; without the list when none is left. */
function withComments(draft: ComposerDraft, change: (now: DraftComment[]) => DraftComment[]): ComposerDraft {
  const { comments = [], ...rest } = draft;
  const next = change(comments);
  return next.length ? { ...rest, comments: next } : rest;
}

export const editComment = (draft: ComposerDraft, key: string, comment: string): ComposerDraft =>
  withComments(draft, (now) => now.map((c) => (c.key === key ? { ...c, comment } : c)));

export const removeComment = (draft: ComposerDraft, key: string): ComposerDraft =>
  withComments(draft, (now) => now.filter((c) => c.key !== key));

export const removeComments = (draft: ComposerDraft): ComposerDraft => withComments(draft, () => []);

/** Whether nothing moved, in the lines and beside them. */
export const samePlace = (a: Pick<Placed, "lines" | "near">, b: Placed): boolean =>
  JSON.stringify(a.lines) === JSON.stringify(b.lines) && sameNear(a.near, b.near);

/**
 * The draft with the comments on `path` where `hunks`, its changes now, have their code; the same one if none moved.
 */
export function followComments(draft: ComposerDraft, path: string, hunks: readonly PatchHunk[]): ComposerDraft {
  let moved = false;
  const next = withComments(draft, (now) =>
    now.map((c) => {
      if (c.path !== path) return c;
      const placed = placeLines(c.lines, c.near, hunks);
      if (c.now === placed.now && samePlace(c, placed)) return c;
      moved = true;
      return Object.assign({ key: c.key, path, comment: c.comment }, placed);
    }),
  );
  return moved ? next : draft;
}

/** The draft's comments as `chat.send` takes them. */
export const sentComments = (draft: ComposerDraft): LineComment[] =>
  (draft.comments ?? []).map(({ path, lines, comment, now }) =>
    now ? { path, lines, comment, now } : { path, lines, comment },
  );

/** A comment as a row of its chip's card: where it is, its code, and what became of that code. */
export const commentRow = (comment: LineComment, i: number, key?: string) => ({
  number: i + 1,
  ...(key ? { key } : {}),
  comment: comment.comment,
  kind: shortWhere(comment),
  text: "",
  code: commentCode(comment.lines),
  ...(comment.now ? { said: LINE_COMMENT_COPY.now[comment.now] } : {}),
});
