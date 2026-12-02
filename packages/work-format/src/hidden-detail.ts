/**
 * Machine detail kept out of what the user reads (STORY-81, ADR 0056): a card's YAML front matter, session ids, and
 * temp and worktree paths. Pure: the text is never changed where it is stored, only in what a view shows, and the view
 * keeps the original one click away (a Details disclosure). Each rule is one pattern here, shared by the chat and the
 * card. Only what is taken out changes: everything else, code above all, stays byte for byte.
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
 * A YAML block: `---`, then `key: value` lines, then `---`, at the start of the text or of a line, and the code fence
 * around it when it has one (group 1).
 */
const YAML_BLOCK =
  /(?:^|\n)(```(?:ya?ml)?[ \t]*\n)?---[ \t]*\r?\n(?:[A-Za-z_][\w-]*:[^\n]*\r?\n)(?:(?:[A-Za-z_][\w-]*:|[ \t]+\S|-[ \t])[^\n]*\r?\n|[ \t]*\r?\n)*?---[ \t]*(?:\r?\n```)?[ \t]*(?=\r?\n|$)/g;

/** A card's keys: an id, with its status or type. */
const CARD_KEYS = (block: string) => /^id:/m.test(block) && /^(?:status|type):/m.test(block);

/**
 * A YAML block is front matter at the very start of the text, inside a yaml fence, or when it carries a card's keys.
 * Anywhere else it is the agent's own words between two rules ("Tests: 42 passed"), and stays.
 */
const isFrontMatter = (block: string, before: string, fence: string | undefined) =>
  before.trim() === "" || /ya?ml/.test(fence ?? "") || CARD_KEYS(block);

/** Where a block came out: no blank lines at either end of the text, one blank line between paragraphs. */
const CUT = "\uE000";

function dropFrontMatter(text: string): string {
  const cut = text.replace(YAML_BLOCK, (block: string, fence: string | undefined, at: number) =>
    isFrontMatter(block, text.slice(0, at), fence) ? CUT : block,
  );
  if (cut === text) return text;
  return cut.replace(/(?:\r?\n)*\uE000(?:\r?\n)*/g, (run: string, at: number, all: string) =>
    at === 0 || at + run.length === all.length ? "" : "\n\n",
  );
}

const UUID = String.raw`[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b`;

/**
 * A session id, only where "session" or "session id" names it. A labelled id goes with its label ("(session id: …)"),
 * and "session <id>" keeps the word so the sentence stays whole ("Your session ended."). Any other id stays.
 */
const SESSION_IDS: readonly [RegExp, string][] = [
  [new RegExp(String.raw`[ \t]*\(\s*session[ _-]?id\s*[:=]?\s*${UUID}\s*\)`, "gi"), ""],
  [new RegExp(String.raw`[ \t]*\bsession[ _-]?id\s*[:=]?\s*${UUID}`, "gi"), ""],
  [new RegExp(String.raw`\b(session)[ \t]+${UUID}`, "gi"), "$1"],
];

const dropSessionIds = (text: string) => SESSION_IDS.reduce((rest, [pattern, by]) => rest.replace(pattern, by), text);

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

/** Fenced code (never touched), inline code (a path in it is shortened, nothing else) and prose. */
const FENCED = /(```[\s\S]*?(?:```|$))/;
const INLINE = /(`[^`\n]+`)/;

function shownProse(text: string): string {
  return text
    .split(INLINE)
    .map((part, i) => (i % 2 === 1 ? shortenPaths(part) : shortenPaths(dropSessionIds(part))))
    .join("");
}

/** `text` as the user reads it, and whether anything was taken out. */
export function shownText(text: string): ShownText {
  const shown = dropFrontMatter(text)
    .split(FENCED)
    .map((part, i) => (i % 2 === 1 ? part : shownProse(part)))
    .join("");
  return shown === text ? { text, hidden: false } : { text: shown, hidden: true };
}
