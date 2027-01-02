/**
 * The annotations Send puts in a chat's composer (STORY-76, ADR 0049): attachments, never text. The composer's box
 * holds only what the user types; each annotation is kept beside it as its number, comment, marked screenshot and the
 * page it was made on, and goes with the message as such. What the agent reads of them is composed on the server.
 */
import type { AttachedFile } from "@featra/work-format/attachment-files";
import type { AnnotationPage, SentAnnotation } from "@featra/work-format/annotations";
import type { Annotation, TakenAnnotations } from "./annotations.ts";
import type { DraftComment } from "./line-comment-draft.ts";

/** An annotation in a draft: numbered as marked on its screenshot, the saved file and its picture, and its page. */
export interface DraftAnnotation {
  number: number;
  comment: string;
  /** The saved screenshot, with its marker drawn in, and the picture to show; null when there is none. */
  screenshot: { path: string; preview: string | null } | null;
  page: AnnotationPage;
}

/** A message drafted in a chat's composer: the text the user writes, and what goes with it. */
export interface ComposerDraft {
  text: string;
  annotations: DraftAnnotation[];
  /**
   * The highest number the draft has given, kept when that annotation is deleted or the draft is on its way to the
   * server, so the next Send numbers on past it.
   */
  highest?: number;
  /** The files attached to it (STORY-84), each saved in the app's attachments; none when absent. */
  files?: DraftFile[];
  /** The comments on changed lines going with it (STORY-101); none when absent. */
  comments?: DraftComment[];
}

/** A file attached in the composer: one the host saved, so it has a path. */
export type DraftFile = AttachedFile & { path: string };

const px = (n: number) => String(Math.round(n));

/** The viewport an annotation was made in: its size, the device shown, and its pixel ratio when not 1. */
export function viewportText(a: AnnotationPage): string {
  const { width, height, dpr, device } = a.viewport;
  return [`${px(width)} × ${px(height)}`, device, dpr !== 1 ? `${dpr}x` : null].filter(Boolean).join(" · ");
}

/** Where the page's dev build says the annotation's element was made: `file:line:column`, or null. */
export function sourceText(a: AnnotationPage): string | null {
  const s = a.source;
  if (!s) return null;
  return [s.file, s.line, s.column].filter((v) => v !== null).join(":");
}

/** A region as its corner and size, in the page's CSS px. */
export function regionText(r: NonNullable<AnnotationPage["region"]>): string {
  return `${px(r.x)}, ${px(r.y)} · ${px(r.width)} × ${px(r.height)}`;
}

/** What an annotation captured of its page, without the pane's id, the comment or the screenshot. */
const pageOf = (a: Annotation): AnnotationPage => ({
  kind: a.kind,
  url: a.url,
  viewport: a.viewport,
  elements: a.elements,
  region: a.region,
  consoleErrors: a.consoleErrors,
  source: a.source,
});

/** A Send's annotations as a draft holds them, numbered in order from `first`, each with the file its shot was saved to. */
export function draftAnnotations({ list, files }: TakenAnnotations, first: number): DraftAnnotation[] {
  return list.map((a, i) => {
    const path = files[i];
    return {
      number: first + i,
      comment: a.comment,
      screenshot: path ? { path, preview: a.screenshot } : null,
      page: pageOf(a),
    };
  });
}

/**
 * The number the next Send's first annotation gets: one past the highest in the draft, so a number deleted is never
 * given again (it is drawn on its screenshot and names its file).
 */
export const nextNumber = (draft: ComposerDraft) =>
  Math.max(draft.highest ?? 0, ...draft.annotations.map((a) => a.number)) + 1;

/** The draft with annotation `n`'s comment changed. */
export const withComment = (draft: ComposerDraft, n: number, comment: string): ComposerDraft => ({
  ...draft,
  annotations: draft.annotations.map((a) => (a.number === n ? { ...a, comment } : a)),
});

/** The draft without annotation `n`; the others keep their numbers. */
export const withoutAnnotation = (draft: ComposerDraft, n: number): ComposerDraft => ({
  ...draft,
  annotations: draft.annotations.filter((a) => a.number !== n),
  highest: nextNumber(draft) - 1,
});

/** The draft without any annotation; the next Send still numbers on past those removed. */
export const withoutAllAnnotations = (draft: ComposerDraft): ComposerDraft => ({
  ...draft,
  annotations: [],
  highest: nextNumber(draft) - 1,
});

/** The draft's annotations as `chat.send` takes them: each with its screenshot's path, not its picture. */
export const sentAnnotations = (draft: ComposerDraft): SentAnnotation[] =>
  draft.annotations.map((a) => ({
    number: a.number,
    comment: a.comment,
    screenshot: a.screenshot?.path ?? null,
    page: a.page,
  }));
