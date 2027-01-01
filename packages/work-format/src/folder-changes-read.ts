/** The client's checks of the Changes pane's answers (STORY-26): they cross the socket, so each field is read defensively. */
import type {
  ChangedFile,
  ChangesScope,
  FilePatch,
  FolderChanges,
  InnerRepos,
  PatchHunk,
  PatchLine,
  Unshown,
} from "./folder-changes.ts";
import { isOneOf, isRecord } from "./utils/guards.ts";

const STATUSES = ["added", "modified", "deleted"] as const;
const UNSHOWN: readonly Unshown[] = ["binary", "large", "unread"];
const KINDS = ["same", "added", "removed"] as const;

const count = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null;
const text = (v: unknown) => (typeof v === "string" ? v : "");
const each = <T>(raw: unknown, read: (item: unknown) => T | null): T[] =>
  Array.isArray(raw) ? raw.map(read).filter((item): item is T => item !== null) : [];

function scopeOf(raw: unknown): ChangesScope {
  if (isRecord(raw) && (raw.kind === "story" || raw.kind === "merged"))
    return { kind: raw.kind, branch: text(raw.branch) };
  return { kind: "project" };
}

function fileOf(raw: unknown): ChangedFile | null {
  if (!isRecord(raw) || !text(raw.path) || !isOneOf(STATUSES, raw.status)) return null;
  return {
    path: text(raw.path),
    status: raw.status,
    added: count(raw.added),
    removed: count(raw.removed),
    unshown: isOneOf(UNSHOWN, raw.unshown) ? raw.unshown : null,
    mark: text(raw.mark),
  };
}

function innerOf(raw: unknown): InnerRepos | null {
  const paths = isRecord(raw) ? each(raw.paths, (path) => text(path) || null) : [];
  return isRecord(raw) && paths.length > 0 ? { count: Math.max(count(raw.count) ?? 0, paths.length), paths } : null;
}

/** The list the server sent; an answer that isn't one is unreadable, with no reason to give. */
export function normalizeFolderChanges(raw: unknown): FolderChanges {
  if (!isRecord(raw) || (raw.state !== "files" && raw.state !== "waiting"))
    return { state: "unreadable", reason: isRecord(raw) ? text(raw.reason) : "" };
  if (raw.state === "waiting") return { state: "waiting" };
  const files = each(raw.files, fileOf);
  const total = isRecord(raw.total) ? raw.total : {};
  const uncounted = count(total.uncounted);
  const inner = innerOf(raw.inner);
  return {
    state: "files",
    scope: scopeOf(raw.scope),
    base: text(raw.base),
    files,
    total: {
      files: Math.max(count(total.files) ?? 0, files.length),
      added: count(total.added) ?? 0,
      removed: count(total.removed) ?? 0,
      ...(uncounted ? { uncounted } : {}),
    },
    ...(inner ? { inner } : {}),
  };
}

function lineOf(raw: unknown): PatchLine | null {
  if (!isRecord(raw) || !isOneOf(KINDS, raw.kind)) return null;
  const line = { kind: raw.kind, text: text(raw.text), old: count(raw.old), new: count(raw.new) };
  return raw.noEnd === true ? { ...line, noEnd: true } : line;
}

const hunkOf = (raw: unknown): PatchHunk | null =>
  isRecord(raw) ? { heading: text(raw.heading), lines: each(raw.lines, lineOf) } : null;

/** One file's changes; null when the answer isn't one. */
export function normalizeFilePatch(raw: unknown): FilePatch | null {
  if (!isRecord(raw)) return null;
  if (isOneOf(UNSHOWN, raw.state)) return { state: raw.state };
  if (raw.state === "none") return { state: "none" };
  if (raw.state !== "lines") return null;
  return { state: "lines", rounds: each(raw.rounds, (round) => each(round, hunkOf)) };
}
