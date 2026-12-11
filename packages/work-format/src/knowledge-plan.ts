/**
 * What a hand-in does to the knowledge files (STORY-97, ADR 0067): each change applied, in order, to the files' text,
 * with the rules the session can't get round. A fact already in its file isn't added again; a fix or a supersede needs
 * the entry it corrects; a removal takes only an entry this card logged. Any refusal refuses the whole hand-in, so a
 * session fixes its list and hands it in again, with nothing half written. Pure: the server reads and writes the files.
 */
import { same } from "./card-report-input.ts";
import type { KnowledgeChange } from "./knowledge-change.ts";
import {
  addDetail,
  entryHead,
  entryKey,
  findEntry,
  hasDetail,
  loggedBy,
  markerText,
  removeSpan,
  replaceEntry,
  toLines,
  type Found,
} from "./knowledge-entries.ts";
import { ADR_DIR, CONTEXT_FILE, NOTES_FILE, type EntryFile } from "./knowledge-files.ts";
import { appendEntry, entryMarker, formatEntry, LOG_FILES } from "./knowledge-log.ts";
import { FEATRA_SCAFFOLD } from "./scaffold.ts";

/** The entry files' text as the server read them from the card's working copy; null for one that isn't there. */
export type KnowledgeTexts = Readonly<Record<EntryFile, string | null>>;

/** The entry files' text, each read by `read`. */
export async function readKnowledgeTexts(read: (file: EntryFile) => Promise<string | null>): Promise<KnowledgeTexts> {
  const [context, decisions, questions, notes] = await Promise.all([
    read(CONTEXT_FILE),
    read(LOG_FILES.decision),
    read(LOG_FILES.question),
    read(NOTES_FILE),
  ]);
  return {
    [CONTEXT_FILE]: context,
    [LOG_FILES.decision]: decisions,
    [LOG_FILES.question]: questions,
    [NOTES_FILE]: notes,
  };
}

export interface PlanContext {
  card: string;
  /** `YYYY-MM-DD`. */
  date: string;
  /** The session handing in, as a reader knows it ("Developer chat 1a2b3c4d"). */
  session: string;
  /** A fresh id for each entry's marker. */
  newId: () => string;
  /** The names of the files in `docs/adr/`, to number a new ADR after them. */
  adrs: readonly string[];
}

export type HandInPlan =
  | {
      ok: true;
      /** Each file that changes, by its path, with its new text: entry files and new ADRs. */
      texts: Record<string, string>;
      /** The changes that changed something, in order. */
      kept: KnowledgeChange[];
      /** The changes whose fact was already in its file, so left out. */
      already: KnowledgeChange[];
    }
  | { ok: false; errors: string[] };

export const PLAN_MESSAGES = {
  missing: (n: number, what: string, file: string) => `Change ${n}: there is no ${what} in ${file}.`,
  ambiguous: (n: number, what: string, file: string) =>
    `Change ${n}: ${file} has more than one ${what}: name it by its marker's id (<!-- featra:ID -->).`,
  notOwn: (n: number, what: string, file: string, card: string) =>
    `Change ${n}: ${what} in ${file} wasn't logged by ${card}, so it stays. Only this card's own entries can be removed.`,
  superseded: (n: number, what: string) => `Change ${n}: ${what} is already superseded.`,
} as const;

/** A missing file's start: the header Featra's setup writes for it. */
export function newKnowledgeFile(path: string): string {
  const entry = FEATRA_SCAFFOLD.find((e) => e.path === path);
  return entry?.kind === "file" ? entry.content : "";
}

/** A new ADR's file name, numbered after `names`, from its title. */
export function adrName(title: string, names: readonly string[]): string {
  const top = Math.max(0, ...names.map((n) => Number(/^(\d{4})-/.exec(n)?.[1] ?? 0)));
  return `${String(top + 1).padStart(4, "0")}-${adrSlug(title)}.md`;
}

const adrSlug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "") || "decision";

/** An ADR in the shape the project's own take: a numbered title, its date and status, then its three sections. */
export function formatAdr(name: string, change: Extract<KnowledgeChange, { kind: "adr" }>, date: string): string {
  const number = name.slice(0, 4);
  return [
    `# ${number} — ${change.title}`,
    "",
    `Date: ${date} · Status: proposed`,
    "",
    "## Context",
    "",
    change.context,
    "",
    "## Decision",
    "",
    change.decision,
    "",
    "## Consequences",
    "",
    change.consequences,
    "",
  ].join("\n");
}

export function planHandIn(files: KnowledgeTexts, changes: readonly KnowledgeChange[], ctx: PlanContext): HandInPlan {
  const texts: Record<string, string> = {};
  const read = (file: EntryFile) => texts[file] ?? files[file] ?? newKnowledgeFile(file);
  const adrs = [...ctx.adrs];
  const errors: string[] = [];
  const kept: KnowledgeChange[] = [];
  const already: KnowledgeChange[] = [];
  const markerId = () => `${ctx.card.toLowerCase()}-${ctx.newId()}`;
  const has = (file: EntryFile, key: string) =>
    toLines(read(file)).some((l) => /^[-*]\s+/.test(l.text) && same(entryKey(l.text), key));
  const append = (file: EntryFile, entry: string) => {
    texts[file] = appendEntry(read(file), entry).text;
  };
  const decisionEntry = (decision: string, why: string, rejected: string[], extra: string | null) => {
    const input = { kind: "decision", decision, why, rejected, card: ctx.card } as const;
    const entry = formatEntry(input, { date: ctx.date, session: ctx.session, id: markerId() });
    return extra ? `${entry}\n  - ${extra}` : entry;
  };
  /** The entry `target` names in `file`, or the refusal, recorded. */
  const find = (n: number, file: EntryFile, target: string, what: string): Found => {
    const found = findEntry(toLines(read(file)), target);
    if (!found.ok) errors.push(PLAN_MESSAGES[found.reason](n, what, file));
    return found;
  };

  /** A term or a note: one bold-named line, added at the end or fixed in place. */
  function named(n: number, file: EntryFile, name: string, text: string, fix: boolean, change: KnowledgeChange) {
    const line = `- **${name}** — ${text}`;
    if (!fix) {
      if (has(file, name)) {
        already.push(change);
        return;
      }
      append(file, `${line} ${entryMarker(markerId())}`);
      kept.push(change);
      return;
    }
    const found = find(n, file, name, `"${name}"`);
    if (!found.ok) return;
    const lines = toLines(read(file));
    const marker = markerText(lines, found.span);
    const next = marker ? `${line} ${marker}` : line;
    if (
      lines
        .slice(found.span.start, found.span.end)
        .map((l) => l.text)
        .join("\n") === next
    ) {
      already.push(change);
      return;
    }
    texts[file] = replaceEntry(read(file), found.span, next);
    kept.push(change);
  }

  for (const [i, change] of changes.entries()) {
    const n = i + 1;
    switch (change.kind) {
      case "term":
        named(n, CONTEXT_FILE, change.term, change.definition, change.fix === true, change);
        break;
      case "note":
        named(n, NOTES_FILE, change.topic, change.note, change.fix === true, change);
        break;
      case "decision": {
        const file = LOG_FILES.decision;
        if (change.supersedes === undefined) {
          if (has(file, change.decision)) {
            already.push(change);
            break;
          }
          append(file, decisionEntry(change.decision, change.why, change.rejected, null));
          kept.push(change);
          break;
        }
        const found = find(n, file, change.supersedes, `decision "${change.supersedes}"`);
        if (!found.ok) break;
        const old = entryHead(toLines(read(file)), found.span);
        if (hasDetail(toLines(read(file)), found.span, "Superseded by")) {
          errors.push(PLAN_MESSAGES.superseded(n, `"${old}"`));
          break;
        }
        texts[file] = addDetail(read(file), found.span, `Superseded by: ${change.decision} (${ctx.date})`);
        append(file, decisionEntry(change.decision, change.why, change.rejected, `Supersedes: ${old}`));
        kept.push(change);
        break;
      }
      case "question": {
        const file = LOG_FILES.question;
        if (has(file, change.question)) {
          already.push(change);
          break;
        }
        const input = { kind: "question", question: change.question, context: change.context, card: ctx.card } as const;
        append(file, formatEntry(input, { date: ctx.date, session: ctx.session, id: markerId() }));
        kept.push(change);
        break;
      }
      case "answer": {
        const from = LOG_FILES.question;
        const found = find(n, from, change.question, `question "${change.question}"`);
        if (!found.ok) break;
        const question = entryHead(toLines(read(from)), found.span);
        texts[from] = removeSpan(read(from), found.span);
        if (!has(LOG_FILES.decision, change.answer))
          append(LOG_FILES.decision, decisionEntry(change.answer, change.why, [], `Answers: ${question}`));
        kept.push(change);
        break;
      }
      case "adr": {
        const name = adrName(change.title, adrs);
        if (adrs.some((a) => a.slice(5) === name.slice(5))) {
          already.push(change);
          break;
        }
        adrs.push(name);
        texts[`${ADR_DIR}/${name}`] = formatAdr(name, change, ctx.date);
        kept.push(change);
        break;
      }
      case "remove": {
        const found = find(n, change.file, change.entry, `entry "${change.entry}"`);
        if (!found.ok) break;
        if (!loggedBy(toLines(read(change.file)), found.span, ctx.card)) {
          errors.push(PLAN_MESSAGES.notOwn(n, `"${change.entry}"`, change.file, ctx.card));
          break;
        }
        texts[change.file] = removeSpan(read(change.file), found.span);
        kept.push(change);
        break;
      }
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, texts, kept, already };
}
