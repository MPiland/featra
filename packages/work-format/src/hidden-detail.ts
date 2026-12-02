/**
 * Machine detail kept out of what the user reads (STORY-81, ADR 0056): YAML front matter, session ids, and temp and
 * worktree paths. Pure: the text is never changed where it is stored, only in what a view shows, and the view keeps
 * the original one click away (a Details disclosure). Each rule is one pattern here, shared by the chat and the card.
 */
import { fileName } from "./tool-label.ts";

/** The disclosure that keeps the original one click away. */
export const HIDDEN_COPY = { details: "Details" } as const;

export interface ShownText {
  /** The text to show, with the detail taken out. */
  text: string;
  /** Something was taken out, so the view offers the original under Details. */
  hidden: boolean;
}

/**
 * A YAML front matter block: `---`, then `key: value` lines, then `---`, at the start of the text or of a line, and the
 * code fence around it when it has one.
 */
const FRONT_MATTER =
  /(?:^|\n)(?:```(?:ya?ml)?[ \t]*\n)?---[ \t]*\r?\n(?:[A-Za-z_][\w-]*:[^\n]*\r?\n)(?:(?:[A-Za-z_][\w-]*:|[ \t]+\S|-[ \t])[^\n]*\r?\n|[ \t]*\r?\n)*?---[ \t]*(?:\r?\n```)?[ \t]*(?=\r?\n|$)/g;

const UUID = String.raw`\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b`;

/** A session id, with the "session" or "session id:" words before it when they are there. */
const SESSION_ID = new RegExp(String.raw`(?:\bsession(?:[ _-]?id)?\s*[:=]?\s*)?${UUID}`, "gi");

/** Where a path is a temp folder's, or a story's worktree: what comes after the marker is the part worth reading. */
const TEMP = /[\\/]AppData[\\/]Local[\\/]Temp[\\/]|^\/(?:private\/)?(?:tmp|var\/folders)\//i;
const WORKTREE = /(?:^|[\\/])\.(?:featra|claude)[\\/]worktrees[\\/][^\\/]+(?:[\\/](.*))?$/i;

/** A run of characters that may be a path: no spaces, quotes or brackets. */
const TOKEN = /[^\s"'`()<>[\]{}|]+/g;
/** Punctuation that ends a sentence after a path rather than belonging to it. */
const TRAILING = /[.,:;!?]+$/;

/** What a temp or worktree path shows: a worktree file as its path in the story, a temp one as its name. */
export function shownPath(path: string): string | null {
  const worktree = WORKTREE.exec(path);
  if (worktree) return worktree[1] ? worktree[1].replace(/\\/g, "/") : "the story's folder";
  if (TEMP.test(path)) return fileName(path);
  return null;
}

function shortenPaths(text: string): string {
  return text.replace(TOKEN, (token) => {
    const end = TRAILING.exec(token)?.[0] ?? "";
    const path = end ? token.slice(0, -end.length) : token;
    const shown = shownPath(path);
    return shown === null ? token : shown + end;
  });
}

/** Tidies what taking things out leaves: doubled spaces, empty brackets, and runs of blank lines. */
const tidy = (text: string) =>
  text
    .replace(/[ \t]*\([ \t]*\)/g, "")
    .replace(/(\S)[ \t]{2,}/g, "$1 ")
    .replace(/[ \t]+([.,;:])/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** `text` as the user reads it, and whether anything was taken out. */
export function shownText(text: string): ShownText {
  const shown = shortenPaths(text.replace(FRONT_MATTER, "\n").replace(SESSION_ID, ""));
  if (shown === text) return { text, hidden: false };
  const tidied = tidy(shown);
  return tidied === text.trim() ? { text, hidden: false } : { text: tidied, hidden: true };
}
