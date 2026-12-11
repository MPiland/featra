/**
 * The knowledge changes a story's or bug's session hands in (STORY-97, ADR 0067): what it learned, as a list Featra
 * applies, rather than edits the session makes itself, so the same list can be written at once (Edit), reviewed in the
 * Accept view (STORY-98) or in the Inbox (STORY-99). Pure: the MCP, the server and the tests share one copy.
 */
import { LOG_LIMITS, type Parsed } from "./knowledge-log.ts";
import { ENTRY_FILES, isEntryFile, knowledgeFile, type EntryFile } from "./knowledge-files.ts";
import { parseId } from "./ids.ts";
import { isRecord } from "./utils/guards.ts";

export { HAND_IN_TOOL } from "./knowledge-files.ts";

/**
 * One change. `fix` corrects a term or note in place; `supersedes` names the decision a new one replaces; `answer`
 * moves an open question to decisions.md; `remove` takes out an entry this card logged earlier. An old entry is named
 * by its marker's id (`<!-- featra:ID -->`) or its first line as the file has it.
 */
export type KnowledgeChange =
  | { kind: "term"; term: string; definition: string; fix?: true }
  | { kind: "note"; topic: string; note: string; fix?: true }
  | { kind: "decision"; decision: string; why: string; rejected: string[]; supersedes?: string }
  | { kind: "question"; question: string; context: string }
  | { kind: "answer"; question: string; answer: string; why: string }
  | { kind: "adr"; title: string; context: string; decision: string; consequences: string }
  | { kind: "remove"; file: EntryFile; entry: string };

export type KnowledgeKind = KnowledgeChange["kind"];
export const KNOWLEDGE_KINDS = ["term", "note", "decision", "question", "answer", "adr", "remove"] as const;

/** A hand-in: the card it is for (a story session leaves it out) and its changes, maybe none. */
export interface HandInInput {
  card?: string;
  changes: KnowledgeChange[];
}

/**
 * What a hand-in did: the card it is kept on, whether its changes were written or kept for review, the files written,
 * and the changes left out because their fact was already logged.
 */
export interface HandInResult {
  card: string;
  state: "written" | "pending";
  files: string[];
  kept: number;
  already: KnowledgeChange[];
}

/** How long a hand-in and its fields may be: an entry stays an entry, an ADR stays short. */
export const HAND_IN_LIMITS = { changes: 30, adr: 4000 } as const;

export const HAND_IN_MESSAGES = {
  notList: `"changes" must be a list of knowledge changes: give an empty list when there is nothing to hand in.`,
  tooMany: `"changes" lists too many: at most ${HAND_IN_LIMITS.changes}.`,
  kind: (n: number) => `Change ${n}: "kind" must be one of ${KNOWLEDGE_KINDS.join(", ")}.`,
  field: (n: number, why: string) => `Change ${n}: ${why}`,
  fixOnly: (n: number) => `Change ${n}: "fix" is for a term or a note.`,
  file: (n: number) =>
    `Change ${n}: only the knowledge files can be changed: ${ENTRY_FILES.join(", ")} (and new ADRs). ` +
    "CLAUDE.md, AGENTS.md and every other file are left to you and the user.",
  adrFile: (n: number) => `Change ${n}: an ADR isn't removed: write a new one that supersedes it.`,
  card: `"card" must be a card id such as STORY-9.`,
} as const;

/** Text on one line, checked like a log entry's: required, and no longer than `max`. */
function line(raw: unknown, name: string, max: number): Parsed<string> {
  const value =
    typeof raw === "string"
      ? raw
          .replace(/<!--[\s\S]*?-->/g, "")
          .replace(/\s+/g, " ")
          .trim()
      : "";
  if (!value) return { ok: false, error: `"${name}" is required: give it as text.` };
  if (value.length > max) return { ok: false, error: `"${name}" is too long: at most ${max} characters.` };
  return { ok: true, value };
}

/** An ADR's section: paragraphs kept, at most `HAND_IN_LIMITS.adr` characters. */
function block(raw: unknown, name: string): Parsed<string> {
  const value =
    typeof raw === "string"
      ? raw
          .replace(/<!--[\s\S]*?-->/g, "")
          .replace(/\r\n/g, "\n")
          .trim()
      : "";
  if (!value) return { ok: false, error: `"${name}" is required: give it as text.` };
  if (value.length > HAND_IN_LIMITS.adr)
    return { ok: false, error: `"${name}" is too long: at most ${HAND_IN_LIMITS.adr} characters.` };
  return { ok: true, value };
}

type Reader = (raw: unknown, name: string) => Parsed<string>;

const head = (raw: unknown, name: string) => line(raw, name, LOG_LIMITS.headline);
const reason = (raw: unknown, name: string) => line(raw, name, LOG_LIMITS.reason);

function rejected(raw: unknown): Parsed<string[]> {
  if (raw === undefined || raw === null) return { ok: true, value: [] };
  if (!Array.isArray(raw) || raw.length > LOG_LIMITS.alternatives)
    return { ok: false, error: `"rejected" is a list of at most ${LOG_LIMITS.alternatives} alternatives.` };
  const out: string[] = [];
  for (const item of raw as unknown[]) {
    const one = line(item, "rejected", LOG_LIMITS.alternative);
    if (!one.ok) return one;
    out.push(one.value);
  }
  return { ok: true, value: out };
}

/** One change of the list, or what to fix in it. */
function parseChange(raw: unknown, n: number): Parsed<KnowledgeChange> {
  const r = isRecord(raw) ? raw : {};
  const fix = r.fix === true ? ({ fix: true } as const) : {};
  if (r.fix === true && r.kind !== "term" && r.kind !== "note")
    return { ok: false, error: HAND_IN_MESSAGES.fixOnly(n) };
  const at = <T>(p: Parsed<T>): Parsed<T> => (p.ok ? p : { ok: false, error: HAND_IN_MESSAGES.field(n, p.error) });
  // The first field that can't be read; later fields aren't read once there is one.
  const read: { problem: string | null } = { problem: null };
  const get = (name: string, reader: Reader = head): string => {
    if (read.problem !== null) return "";
    const one = reader(r[name], name);
    if (one.ok) return one.value;
    read.problem = HAND_IN_MESSAGES.field(n, one.error);
    return "";
  };
  const done = (value: KnowledgeChange): Parsed<KnowledgeChange> =>
    read.problem === null ? { ok: true, value } : { ok: false, error: read.problem };
  switch (r.kind) {
    case "term":
      return done({ kind: "term", term: get("term"), definition: get("definition", reason), ...fix });
    case "note":
      return done({ kind: "note", topic: get("topic"), note: get("note", reason), ...fix });
    case "decision": {
      const value = { decision: get("decision"), why: get("why", reason) };
      const alts = at(rejected(r.rejected));
      const old = r.supersedes === undefined || r.supersedes === null ? null : at(head(r.supersedes, "supersedes"));
      if (read.problem === null && !alts.ok) return alts;
      if (read.problem === null && old && !old.ok) return old;
      const supersedes = old?.ok ? { supersedes: old.value } : {};
      return done({ kind: "decision", ...value, rejected: alts.ok ? alts.value : [], ...supersedes });
    }
    case "question":
      return done({ kind: "question", question: get("question"), context: get("context", reason) });
    case "answer":
      return done({ kind: "answer", question: get("question"), answer: get("answer"), why: get("why", reason) });
    case "adr":
      return done({
        kind: "adr",
        title: get("title"),
        context: get("context", block),
        decision: get("decision", block),
        consequences: get("consequences", block),
      });
    case "remove": {
      const file = knowledgeFile(r.file);
      if (file === null) return { ok: false, error: HAND_IN_MESSAGES.file(n) };
      if (!isEntryFile(file)) return { ok: false, error: HAND_IN_MESSAGES.adrFile(n) };
      const entry = at(head(r.entry, "entry"));
      return entry.ok ? { ok: true, value: { kind: "remove", file, entry: entry.value } } : entry;
    }
    default:
      return { ok: false, error: HAND_IN_MESSAGES.kind(n) };
  }
}

/** A list of changes as stored or given, or the first problem in it. */
export function parseChanges(raw: unknown): Parsed<KnowledgeChange[]> {
  if (!Array.isArray(raw)) return { ok: false, error: HAND_IN_MESSAGES.notList };
  if (raw.length > HAND_IN_LIMITS.changes) return { ok: false, error: HAND_IN_MESSAGES.tooMany };
  const out: KnowledgeChange[] = [];
  for (const [i, item] of (raw as unknown[]).entries()) {
    const one = parseChange(item, i + 1);
    if (!one.ok) return one;
    out.push(one.value);
  }
  return { ok: true, value: out };
}

/** The input of `hand_in_knowledge`, checked: an agent's input is data from outside, and a refusal says what to fix. */
export function parseHandIn(raw: unknown): Parsed<HandInInput> {
  const r = isRecord(raw) ? raw : {};
  const id = typeof r.card === "string" ? r.card.trim().toUpperCase() : "";
  if (r.card !== undefined && r.card !== null && !parseId(id)) return { ok: false, error: HAND_IN_MESSAGES.card };
  const changes = parseChanges(r.changes);
  if (!changes.ok) return changes;
  return { ok: true, value: { ...(id ? { card: id } : {}), changes: changes.value } };
}

/** The server's answer to a hand-in, checked by the MCP: null when it isn't one. */
export function parseHandInResult(raw: unknown): HandInResult | null {
  if (!isRecord(raw) || typeof raw.card !== "string" || (raw.state !== "written" && raw.state !== "pending"))
    return null;
  if (!Array.isArray(raw.files) || !raw.files.every((f) => typeof f === "string")) return null;
  if (typeof raw.kept !== "number") return null;
  const already = parseChanges(raw.already ?? []);
  if (!already.ok) return null;
  return { card: raw.card, state: raw.state, files: raw.files.map(String), kept: raw.kept, already: already.value };
}
