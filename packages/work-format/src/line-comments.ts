/**
 * Comments on the changed lines of a chat's folder (STORY-101, ADR 0079): what one is, how its lines are named, and
 * what one message takes. A line is known by its file, side and number (ADR 0078); the comment keeps the line's text
 * too, so it can tell when the code is no longer what was commented on (`line-comment-place.ts`). Pure, with its
 * words beside it.
 */
import { shownLine } from "./diff-text.ts";
import type { LineKind, PatchLine } from "./folder-changes.ts";
import { shownCode } from "./hidden-characters.ts";
import { isOneOf, isRecord } from "./utils/guards.ts";

/** A line as it was when it was commented on: a removed line has only its old number, an added one only its new. */
export type CommentLine = Pick<PatchLine, "kind" | "text" | "old" | "new">;

/** What became of the code since: other code is at those lines, or nothing is there among the changes any more. */
export type CommentNow = "changed" | "away";

export interface LineComment {
  /** From the folder's root, with `/`. */
  path: string;
  /** In order, and next to each other in the file. Never empty. */
  lines: CommentLine[];
  /** Empty when the user took its text away again, as an annotation's can be. */
  comment: string;
  /** Left out while the code is as it was commented on. */
  now?: CommentNow;
}

/** How much one message takes. More is said to be too much, and never cut. */
export const COMMENT_LIMITS = {
  comments: 50,
  /** One comment's lines, and their characters. */
  lines: 200,
  code: 20_000,
  /** The characters of every comment's code together. */
  total: 100_000,
  comment: 10_000,
  path: 4096,
} as const;

export const LINE_COMMENT_COPY = {
  comments: "Comments",
  chip: (n: number) => `Comments · ${n}`,
  clear: "Remove all comments",
  edit: (n: number) => `Edit comment ${n}`,
  remove: (n: number) => `Delete comment ${n}`,
  field: (n: number) => `Text of comment ${n}`,
  hint: "Select a line number to comment. Hold Shift to select more lines.",
  /** A line's number, as a button's name. */
  line: (line: Pick<PatchLine, "kind" | "old" | "new">) =>
    line.kind === "removed" ? `Comment on old line ${line.old}` : `Comment on line ${line.new}`,
  /** `where` is the lines: "line 4", "old lines 3–4". */
  on: (where: string) => `Comment on ${where}`,
  add: "Add comment",
  cancel: "Cancel",
  added: "Comment added to your message.",
  now: {
    changed: "This code has changed since you commented.",
    away: "This code is no longer in the changes.",
  } satisfies Record<CommentNow, string>,
  cant: (why: string) => `You can't comment here. ${why}`,
  ask: (where: string) => `Discard your unfinished comment on ${where}?`,
  discard: "Discard",
  keep: "Keep writing",
  tooLong: `A comment takes up to ${COMMENT_LIMITS.lines} lines.`,
  tooWide: "These lines are too long to comment on.",
  full: `A message takes up to ${COMMENT_LIMITS.comments} comments. Send it or delete some first.`,
  tooMuch: "The comments hold too much code for one message. Send it or delete some first.",
} as const;

/** "line 4", "lines 4–9". */
const span = (numbers: readonly number[]): string => {
  const from = numbers[0] ?? 0;
  const to = numbers.at(-1) ?? 0;
  return from === to ? `line ${from}` : `lines ${from}–${to}`;
};

/** The numbers the lines are known by, on each side: a line both sides have counts as new. */
function sides(lines: readonly CommentLine[]) {
  return {
    old: lines.flatMap((l) => (l.kind === "removed" && l.old !== null ? [l.old] : [])),
    now: lines.flatMap((l) => (l.kind !== "removed" && l.new !== null ? [l.new] : [])),
  };
}

/** The lines in words: "line 4", "old lines 3–4", and both for a change that removes and adds. */
export function linesText(lines: readonly CommentLine[]): string {
  const { old, now } = sides(lines);
  if (old.length === 0) return span(now);
  return now.length === 0 ? `old ${span(old)}` : `old ${span(old)}, new ${span(now)}`;
}

type Where = Pick<LineComment, "path" | "lines">;

/** The file and the lines in words. */
export const whereText = ({ path, lines }: Where): string => `${shownCode(path)}, ${linesText(lines)}`;

/** The same, short enough for the message box: the file's own name and the numbers ("save.ts 4–9"). */
export const shortWhere = ({ path, lines }: Where): string =>
  `${shownCode(path.slice(path.lastIndexOf("/") + 1))} ${linesText(lines).replaceAll(/lines? /g, "")}`;

/**
 * Each line's text as a reader may have it: hidden characters named, and a Windows line end only where they are mixed.
 */
export function commentCode(lines: readonly CommentLine[]): string[] {
  const windows = lines.filter((l) => l.text.endsWith("\r")).length;
  return lines.map((l) => shownLine(l.text, windows > 0 && windows < lines.length));
}

const codeSize = (lines: readonly CommentLine[]) => lines.reduce((n, l) => n + l.text.length + 1, 0);

/** Why `lines` can't have a comment, or null when they can. */
export function linesRefusal(lines: readonly CommentLine[]): string | null {
  if (lines.length > COMMENT_LIMITS.lines) return LINE_COMMENT_COPY.tooLong;
  return codeSize(lines) > COMMENT_LIMITS.code ? LINE_COMMENT_COPY.tooWide : null;
}

/** Why one message can't take `comments`, or null when it can. */
export function commentsRefusal(comments: readonly Pick<LineComment, "lines">[]): string | null {
  if (comments.length > COMMENT_LIMITS.comments) return LINE_COMMENT_COPY.full;
  const total = comments.reduce((n, c) => n + codeSize(c.lines), 0);
  return total > COMMENT_LIMITS.total ? LINE_COMMENT_COPY.tooMuch : null;
}

const KINDS: readonly LineKind[] = ["same", "added", "removed"];
const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;

function readLine(raw: unknown): CommentLine | null {
  if (!isRecord(raw) || !isOneOf(KINDS, raw.kind) || typeof raw.text !== "string" || raw.text.includes("\n"))
    return null;
  const old = raw.kind === "added" ? null : raw.old;
  const now = raw.kind === "removed" ? null : raw.new;
  if ((old !== null && !isNumber(old)) || (now !== null && !isNumber(now))) return null;
  return { kind: raw.kind, text: raw.text, old, new: now };
}

/** A message's comments read from the socket or a saved chat; null when any isn't one. */
export function readLineComments(raw: unknown): LineComment[] | null {
  if (!Array.isArray(raw) || raw.length > COMMENT_LIMITS.comments) return null;
  const read: LineComment[] = [];
  for (const c of raw as unknown[]) {
    if (!isRecord(c) || typeof c.path !== "string" || !c.path || c.path.length > COMMENT_LIMITS.path) return null;
    if (typeof c.comment !== "string" || c.comment.length > COMMENT_LIMITS.comment) return null;
    if (!Array.isArray(c.lines) || c.lines.length === 0 || c.lines.length > COMMENT_LIMITS.lines) return null;
    const lines = (c.lines as unknown[]).map(readLine).filter((l): l is CommentLine => l !== null);
    if (lines.length !== c.lines.length) return null;
    const comment: LineComment = { path: c.path, lines, comment: c.comment };
    if (c.now === "changed" || c.now === "away") comment.now = c.now;
    read.push(comment);
  }
  return read;
}
