/**
 * The project's knowledge files (FEAT-12): the only files a hand-in may change. Light (no scaffold, no YAML), so any
 * side can name them. CLAUDE.md, AGENTS.md and every other file are outside them, whatever the path says.
 */
import { LOG_FILES } from "./log-files.ts";

/** Domain terms. */
export const CONTEXT_FILE = "CONTEXT.md";
/** How-to notes and gotchas: build quirks, test traps, commands (STORY-97). */
export const NOTES_FILE = "NOTES.md";
/** Architecture decision records, one file each. */
export const ADR_DIR = "docs/adr";
/** The MCP tool a session hands its knowledge changes in with. Here, so a role's prompt can name it without the parser. */
export const HAND_IN_TOOL = "hand_in_knowledge";

/** The knowledge files a hand-in adds entries to, fixes in place or removes its own entries from. */
export const ENTRY_FILES = [CONTEXT_FILE, LOG_FILES.decision, LOG_FILES.question, NOTES_FILE] as const;
export type EntryFile = (typeof ENTRY_FILES)[number];

/** A path as a project's knowledge files are named: "/" separated, no "." or ".." parts, no leading "/". */
const clean = (raw: string) => raw.trim().replaceAll("\\", "/").replace(/^\.\//, "");

/**
 * The knowledge file `raw` names, as the project names it, or null when it names anything else: CLAUDE.md, AGENTS.md,
 * a file in another folder, or a path that climbs out (`docs/adr/../../CLAUDE.md`). An ADR is a `.md` file directly in
 * `docs/adr/`.
 */
export function knowledgeFile(raw: unknown): EntryFile | `${typeof ADR_DIR}/${string}` | null {
  if (typeof raw !== "string") return null;
  const path = clean(raw);
  const parts = path.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return null;
  const entry = ENTRY_FILES.find((f) => f === path);
  if (entry) return entry;
  const adr = parts.length === 3 && `${parts[0]}/${parts[1]}` === ADR_DIR && /^[\w.-]+\.md$/.test(parts[2] ?? "");
  return adr ? `${ADR_DIR}/${parts[2]}` : null;
}

/**
 * Whether `path`, "/" separated and relative to the project's folder, may take a hand-in's write once links are
 * followed (STORY-97 review): an entry file, in any folder (a project may keep its knowledge in `docs/` and link it),
 * or a `.md` file directly in `docs/adr/` (an ADR or its index), whatever the case. Never CLAUDE.md or AGENTS.md.
 */
export function isKnowledgePath(path: string): boolean {
  const parts = path.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return false;
  const name = (parts.at(-1) ?? "").toLowerCase();
  if (ENTRY_FILES.some((f) => f.toLowerCase() === name)) return true;
  return parts.length === 3 && `${parts[0]}/${parts[1]}`.toLowerCase() === ADR_DIR && /^[\w.-]+\.md$/i.test(name);
}

/** Whether `path` is one of the files a hand-in adds entries to (not an ADR). */
export const isEntryFile = (path: string): path is EntryFile => ENTRY_FILES.some((f) => f === path);
