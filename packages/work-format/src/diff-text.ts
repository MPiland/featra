/** Reading what git says of changed files, for the Changes pane (STORY-26). Pure: text in, the pane's shapes out. */
import {
  FOLDER_CHANGES_LIMITS,
  type FilePatch,
  type FileStatus,
  type PatchHunk,
  type PatchLine,
} from "./folder-changes.ts";
import { shownCode } from "./hidden-characters.ts";

/** A file as `git diff --raw --numstat -z` has it. */
export interface DiffEntry {
  path: string;
  status: FileStatus;
  /** Null for a binary file. */
  added: number | null;
  removed: number | null;
  /** Git can't read it now, so it can't count its lines. */
  unread?: true;
}

const statusOf = (letter: string | undefined): FileStatus =>
  letter === "A" ? "added" : letter === "D" ? "deleted" : "modified";

/** A record of `git diff --raw -z`, before its path. */
const RAW = /^:(\d+) (\d+) \S+ \S+ ([A-Z])/;

/** The files `git diff --raw -z --no-renames` names, with what happened to each, before anything is read of them. */
export function parseRaw(out: string): Map<string, FileStatus> {
  const parts = out.split("\0");
  const files = new Map<string, FileStatus>();
  for (let i = 0; i < parts.length; i++) {
    const record = RAW.exec(parts[i] ?? "");
    const path = record ? (parts[++i] ?? "") : "";
    if (record && !files.has(path)) files.set(path, statusOf(record[3]));
  }
  return files;
}

/**
 * The files `git diff --raw --numstat -z --no-renames` names, each once. A file only touched, whose content and mode
 * are the same, is left out: git's index says it may differ until something refreshes it, and Featra never does. A
 * file in conflict has a record for the conflict and one for its content.
 */
export function parseRawNumstat(out: string): DiffEntry[] {
  const parts = out.split("\0");
  const raw = new Map<string, { status: FileStatus; sure: boolean }>();
  const counts = new Map<string, { added: number | null; removed: number | null }>();
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] ?? "";
    const record = RAW.exec(part);
    if (record) {
      const path = parts[++i] ?? "";
      const [, from, to, letter] = record;
      const known = raw.get(path);
      raw.set(path, {
        status: letter === "U" && known ? known.status : statusOf(letter),
        sure: known?.sure === true || letter !== "M" || from !== to,
      });
      continue;
    }
    const stat = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(part);
    if (!stat) continue;
    const [, added = "-", removed = "-", path = ""] = stat;
    const binary = added === "-";
    counts.set(path, { added: binary ? null : Number(added), removed: binary ? null : Number(removed) });
  }
  return [...raw].flatMap(([path, { status, sure }]) => {
    const count = counts.get(path) ?? { added: 0, removed: 0 };
    return sure || count.added !== 0 || count.removed !== 0 ? [{ path, status, ...count }] : [];
  });
}

/** A hunk's header, up to its second `@@`: what follows is the file's own text, which can hold any character. */
const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** A patch that doesn't add up, so nothing in it can be relied on. */
class UnreadPatch extends Error {}

/**
 * The hunks of one file's patch, and whether git calls the file binary. A line belongs to its hunk because the header
 * counts it, not because of how it looks: what a file holds can look like anything git writes. Lines end with "\n"
 * alone, as they do for git. Throws `UnreadPatch` when the lines aren't as many as the header says.
 */
function readPatch(patch: string): { hunks: PatchHunk[]; binary: boolean } {
  const hunks: PatchHunk[] = [];
  let binary = false;
  let lines: PatchLine[] | null = null;
  /** The next line's number on each side, and how many lines of it are still to come. */
  const old = { at: 0, left: 0 };
  const now = { at: 0, left: 0 };
  const next = (side: typeof old): number => {
    if (side.left === 0) throw new UnreadPatch("more lines than the header says");
    side.left -= 1;
    return side.at++;
  };
  const rows = patch.split("\n");
  if (rows.at(-1) === "") rows.pop();
  for (const row of rows) {
    if (lines && old.left + now.left > 0) {
      const text = row.slice(1);
      if (row.startsWith("+")) lines.push({ kind: "added", text, old: null, new: next(now) });
      else if (row.startsWith("-")) lines.push({ kind: "removed", text, old: next(old), new: null });
      // `diff.suppressBlankEmpty` leaves the space of an empty line out.
      else if (row.startsWith(" ") || row === "") lines.push({ kind: "same", text, old: next(old), new: next(now) });
      else if (row.startsWith("\\")) markNoEnd(lines);
      else throw new UnreadPatch("a line that is neither side's");
      continue;
    }
    const start = HUNK.exec(row);
    if (start) {
      const [header, from, removed = "1", to, added = "1"] = start;
      Object.assign(old, { at: Number(from), left: Number(removed) });
      Object.assign(now, { at: Number(to), left: Number(added) });
      lines = [];
      hunks.push({ heading: row.slice(header.length).trim(), lines });
    } else if (lines && row.startsWith("\\")) markNoEnd(lines);
    // A file replaced by a link, or a link by a file, is two patches: the next one's names follow.
    else if (row.startsWith("diff --git ")) lines = null;
    else if (lines) throw new UnreadPatch("more lines than the header says");
    // Before the first hunk: names, modes, and git's own words for a file it won't show.
    else if (row.startsWith("Binary files ") && row.endsWith(" differ")) binary = true;
    else if (row.startsWith("@@")) throw new UnreadPatch("a header that can't be read");
  }
  if (old.left + now.left > 0) throw new UnreadPatch("fewer lines than the header says");
  return { hunks, binary };
}

function markNoEnd(lines: PatchLine[]) {
  const last = lines.at(-1);
  if (last) last.noEnd = true;
}

/** The hunks of one file's patch; throws when it doesn't add up. */
export const parsePatch = (patch: string): PatchHunk[] => readPatch(patch).hunks;

/** A new file's text as its patch: every line added. */
export function newFileHunks(text: string): PatchHunk[] {
  if (text === "") return [];
  const ended = text.endsWith("\n");
  const rows = (ended ? text.slice(0, -1) : text).split("\n");
  const lines = rows.map((row, i): PatchLine => ({ kind: "added", text: row, old: null, new: i + 1 }));
  const last = lines.at(-1);
  if (last && !ended) last.noEnd = true;
  return [{ heading: "", lines }];
}

/** How many lines `text` has, as git counts an added file's. */
export function lineCount(text: string): number {
  if (text === "") return 0;
  const ends = text.split("\n").length - 1;
  return text.endsWith("\n") ? ends : ends + 1;
}

/** Whether git takes `bytes` for a binary file: a NUL among the first 8000, as its own rule is. */
export const looksBinary = (bytes: Uint8Array): boolean => bytes.subarray(0, 8000).includes(0);

/** What the pane shows for a file whose patches, one for each merge, are `patches`; `binary` when git says so. */
export function filePatch(rounds: readonly PatchHunk[][], binary = false): FilePatch {
  const kept = rounds.filter((hunks) => hunks.length > 0);
  if (kept.length === 0) return { state: binary ? "binary" : "none" };
  let lines = 0;
  let text = 0;
  for (const hunk of kept.flat()) {
    lines += hunk.lines.length;
    for (const line of hunk.lines) text += line.text.length;
  }
  if (lines > FOLDER_CHANGES_LIMITS.patchLines || text > FOLDER_CHANGES_LIMITS.patchText) return { state: "large" };
  return { state: "lines", rounds: kept };
}

/**
 * `filePatch` of what git printed for one file, once for each merge, with `more` after the last one's: the lines of a
 * file git was told to forget. One that doesn't add up can't be read, which is never said as having no lines.
 */
export function gitPatch(patches: readonly string[], more: readonly PatchHunk[] = []): FilePatch {
  try {
    const read = patches.map(readPatch);
    const rounds = read.map(({ hunks }) => hunks);
    if (more.length > 0) rounds.push([...(rounds.pop() ?? []), ...more]);
    return filePatch(
      rounds,
      read.some(({ binary }) => binary),
    );
  } catch (err) {
    if (err instanceof UnreadPatch) return { state: "unread" };
    throw err;
  }
}

/**
 * What the changed lines of a file say of its line ends: `mixed` when some of them end as on Windows and some don't, and
 * `only` when nothing but the ends changed, so both sides of each change read the same.
 */
export function changedEndings(rounds: readonly (readonly PatchHunk[])[]): { mixed: boolean; only: boolean } {
  const ends = new Set<boolean>();
  let only = true;
  for (const hunk of rounds.flat()) {
    const words = { added: [] as string[], removed: [] as string[] };
    for (const { kind, text, noEnd } of hunk.lines) {
      if (kind === "same") continue;
      words[kind].push(text.replace(/\r$/, ""));
      if (!noEnd) ends.add(text.endsWith("\r"));
    }
    if (words.added.length !== words.removed.length || words.added.some((w, i) => w !== words.removed[i])) only = false;
  }
  const mixed = ends.size > 1;
  return { mixed, only: only && mixed };
}

/** A line as the pane shows it: `shownCode`, but for a Windows line end where the changes don't mix them (`mixed`). */
export const shownLine = (text: string, mixed: boolean): string => shownCode(mixed ? text : text.replace(/\r$/, ""));

/** The line numbers a line is known by: its own side's, the new one for a line both sides have. */
export const lineSide = (line: PatchLine): { side: "old" | "new"; line: number } =>
  line.new === null ? { side: "old", line: line.old ?? 0 } : { side: "new", line: line.new };

/** Where each text that is in `lines` once is, looked for from `from` up to `to`; -1 for one that is there more often. */
function onceIn(lines: readonly string[], from: number, to: number): Map<string, number> {
  const at = new Map<string, number>();
  for (let i = from; i < to; i++) {
    const text = lines[i] ?? "";
    at.set(text, at.has(text) ? -1 : i);
  }
  return at;
}

/**
 * Where line `at` of `before` is in `after`, so a view can keep showing it when the file changes: the same place when
 * nothing above it changed, and moved with the end when nothing below it did. Between two changes the lines around it
 * that are still there say where it was; the line with its text nearest to that is it, or that place once it is gone.
 */
export function placeOf(before: readonly string[], at: number, after: readonly string[]): number {
  const text = before[at];
  if (text === undefined || after.length === 0) return 0;
  const shift = after.length - before.length;
  const shorter = Math.min(before.length, after.length);
  let head = 0;
  while (head < shorter && before[head] === after[head]) head++;
  if (at < head) return at;
  /** The first line of the end that is the same in both. */
  let end = before.length;
  while (end > head && end + shift > head && before[end - 1] === after[end - 1 + shift]) end--;
  if (at >= end) return at + shift;
  // Between the two, only a line that is there once on both sides is surely the same one.
  const was = onceIn(before, head, end);
  const now = onceIn(after, head, end + shift);
  const placed = (i: number): number => {
    if (i < head) return i;
    if (i >= end) return i + shift;
    const line = before[i] ?? "";
    return was.get(line) === -1 ? -1 : (now.get(line) ?? -1);
  };
  if (placed(at) >= 0) return placed(at);
  let above = at - 1;
  while (above >= 0 && placed(above) < 0) above--;
  let below = at + 1;
  while (below < before.length && placed(below) < 0) below++;
  const next = above < 0 ? 0 : placed(above) + 1;
  // As far above the next one that is left as it was, unless what was between them is gone too.
  const near = below < before.length ? Math.max(next, placed(below) - (below - at)) : next;
  const place = above < 0 && below === before.length ? at : near;
  let best = -1;
  for (let i = head; i < end + shift; i++)
    if (after[i] === text && (best < 0 || Math.abs(i - place) < Math.abs(best - place))) best = i;
  return best >= 0 ? best : Math.min(place, after.length - 1);
}
