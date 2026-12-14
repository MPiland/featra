/**
 * What a hand-in does to the knowledge files (STORY-97, ADR 0067): each change applied, in order, to the files' text,
 * with the rules the session can't get round. A change already applied, or a fact already in its file, isn't added
 * again; a fix or a supersede needs the entry it corrects; a removal takes only an entry this card logged. Any refusal
 * refuses the whole hand-in, so a session fixes its list and hands it in again, with nothing half written. Pure: the
 * server reads and writes the files.
 */
import { same } from "./card-report-input.ts";
import { ADR_INDEX, adrName, formatAdr, withAdrRow, type AdrFile } from "./knowledge-adr.ts";
import { changeId, judgedById, type KnowledgeChange } from "./knowledge-change.ts";
import {
  addDetail,
  detailsOf,
  entriesOf,
  entryLines,
  entryMarkerId,
  entryTitle,
  findEntry,
  hasDetail,
  loggedBy,
  markerText,
  removeSpan,
  replaceEntry,
  toLines,
  type Entry,
  type Found,
} from "./knowledge-entries.ts";
import { ADR_DIR, CONTEXT_FILE, NOTES_FILE, type EntryFile } from "./knowledge-files.ts";
import { appendEntry, entryMarker, formatEntry, LOG_FILES } from "./knowledge-log.ts";
import { FEATRA_SCAFFOLD } from "./scaffold.ts";
import { assertNever } from "./utils/guards.ts";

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
  /** The project's ADRs, to number a new one after them and to know one already written. */
  adrs: readonly AdrFile[];
  /** The ADR index's text, to add a new ADR's row to; null or left out when there is none. */
  adrIndex?: string | null;
  /** The ids of the card's answers, supersedes, removals and ADRs already written: handed in again, left out. */
  applied?: ReadonlySet<string>;
}

/** What one kept change did: its id, the markers of the entries it wrote, and those of the entries it removed. */
export interface ChangeRecord {
  id: string;
  change: KnowledgeChange;
  markers: string[];
  removed: string[];
}

export type HandInPlan =
  | {
      ok: true;
      /** Each file that changes, by its path, with its new text: entry files, new ADRs and the ADR index. */
      texts: Record<string, string>;
      /** The changes that changed something, in order. */
      kept: KnowledgeChange[];
      /** What each kept change did, in the same order. */
      records: ChangeRecord[];
      /** The changes already applied, or whose fact was already in its file, so left out. */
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

const named = (e: Entry, name: string) => same(e.key, name) || same(e.title, name);

export function planHandIn(files: KnowledgeTexts, changes: readonly KnowledgeChange[], ctx: PlanContext): HandInPlan {
  const texts: Record<string, string> = {};
  const read = (file: EntryFile) => texts[file] ?? files[file] ?? newKnowledgeFile(file);
  const lines = (file: EntryFile) => toLines(read(file));
  const adrs = [...ctx.adrs];
  const indexPath = `${ADR_DIR}/${ADR_INDEX}`;
  const errors: string[] = [];
  const records: ChangeRecord[] = [];
  const already: KnowledgeChange[] = [];
  const seen = new Set(ctx.applied ?? []);
  // The markers the change being applied writes, and those of the entries it removes.
  let markers: string[] = [];
  let removed: string[] = [];
  // Whether the removal being applied was written before (its id applied).
  let removedBefore = false;
  const markerId = () => {
    const id = `${ctx.card.toLowerCase()}-${ctx.newId()}`;
    markers.push(id);
    return id;
  };
  const entries = (file: EntryFile) => entriesOf(lines(file));
  const has = (file: EntryFile, name: string) => entries(file).some((e) => named(e, name));
  /** The decisions that still hold: none superseded. */
  const live = (decision: string) =>
    entries(LOG_FILES.decision).some(
      (e) => named(e, decision) && !hasDetail(lines(LOG_FILES.decision), e.span, "Superseded by"),
    );
  const answered = (question: string) =>
    entries(LOG_FILES.decision).some((e) =>
      detailsOf(lines(LOG_FILES.decision), e.span, "Answers").some((q) => same(q, question)),
    );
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
    const found = findEntry(lines(file), target);
    if (!found.ok) errors.push(PLAN_MESSAGES[found.reason](n, what, file));
    return found;
  };

  /** A term or a note: one bold-named line, added at the end or fixed in place. True when it changed the file. */
  function namedEntry(n: number, file: EntryFile, name: string, text: string, fix: boolean): boolean {
    const line = `- **${name}** — ${text}`;
    if (!fix) {
      if (has(file, name)) return false;
      append(file, `${line} ${entryMarker(markerId())}`);
      return true;
    }
    const found = find(n, file, name, `"${name}"`);
    if (!found.ok) return false;
    const marker = markerText(lines(file), found.span);
    const next = marker ? `${line} ${marker}` : line;
    if (entryLines(lines(file), found.span).join("\n") === next) return false;
    texts[file] = replaceEntry(read(file), found.span, next);
    return true;
  }

  /** A decision that supersedes another: the old one marked, the new one logged unless it already holds. */
  function supersede(n: number, change: Extract<KnowledgeChange, { kind: "decision" }>, target: string): boolean {
    const file = LOG_FILES.decision;
    const found = find(n, file, target, `decision "${target}"`);
    if (!found.ok) return false;
    const old = entryTitle(lines(file), found.span);
    const exists = live(change.decision);
    if (hasDetail(lines(file), found.span, "Superseded by")) {
      if (!exists) errors.push(PLAN_MESSAGES.superseded(n, `"${old}"`));
      return false;
    }
    texts[file] = addDetail(read(file), found.span, `Superseded by: ${change.decision} (${ctx.date})`);
    if (!exists) append(file, decisionEntry(change.decision, change.why, change.rejected, `Supersedes: ${old}`));
    return true;
  }

  function apply(n: number, change: KnowledgeChange): boolean {
    switch (change.kind) {
      case "term":
        return namedEntry(n, CONTEXT_FILE, change.term, change.definition, change.fix === true);
      case "note":
        return namedEntry(n, NOTES_FILE, change.topic, change.note, change.fix === true);
      case "decision":
        if (change.supersedes !== undefined) return supersede(n, change, change.supersedes);
        if (live(change.decision)) return false;
        append(LOG_FILES.decision, decisionEntry(change.decision, change.why, change.rejected, null));
        return true;
      case "question": {
        if (has(LOG_FILES.question, change.question) || answered(change.question)) return false;
        const input = { kind: "question", question: change.question, context: change.context, card: ctx.card } as const;
        append(LOG_FILES.question, formatEntry(input, { date: ctx.date, session: ctx.session, id: markerId() }));
        return true;
      }
      case "answer": {
        const from = LOG_FILES.question;
        if (!has(from, change.question) && answered(change.question)) return false;
        const found = find(n, from, change.question, `question "${change.question}"`);
        if (!found.ok) return false;
        const question = entryTitle(lines(from), found.span);
        texts[from] = removeSpan(read(from), found.span);
        if (!live(change.answer))
          append(LOG_FILES.decision, decisionEntry(change.answer, change.why, [], `Answers: ${question}`));
        return true;
      }
      case "adr": {
        if (adrs.some((a) => a.title !== null && same(a.title, change.title))) return false;
        const name = adrName(
          change.title,
          adrs.map((a) => a.name),
        );
        adrs.push({ name, title: change.title });
        texts[`${ADR_DIR}/${name}`] = formatAdr(name, change, ctx.date);
        const index = texts[indexPath] ?? ctx.adrIndex;
        const row = index ? withAdrRow(index, name, change.title) : null;
        if (row !== null) texts[indexPath] = row;
        return true;
      }
      case "remove": {
        // The files decide first: an entry that is there again is removed again; one gone that this card removed is
        // already done.
        const there = findEntry(lines(change.file), change.entry);
        if (!there.ok && there.reason === "missing" && removedBefore) return false;
        const found = find(n, change.file, change.entry, `entry "${change.entry}"`);
        if (!found.ok) return false;
        if (!loggedBy(lines(change.file), found.span, ctx.card)) {
          errors.push(PLAN_MESSAGES.notOwn(n, `"${change.entry}"`, change.file, ctx.card));
          return false;
        }
        const marker = entryMarkerId(lines(change.file), found.span);
        if (marker !== null) removed.push(marker);
        texts[change.file] = removeSpan(read(change.file), found.span);
        return true;
      }
      default:
        return assertNever(change);
    }
  }

  for (const [i, change] of changes.entries()) {
    const id = changeId(change);
    markers = [];
    removed = [];
    removedBefore = change.kind === "remove" && seen.has(id);
    if (judgedById(change)) {
      if (seen.has(id) && change.kind !== "remove") {
        already.push(change);
        continue;
      }
      seen.add(id);
    }
    if (apply(i + 1, change)) records.push({ id, change, markers, removed });
    else if (errors.length === 0) already.push(change);
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, texts, kept: records.map((r) => r.change), records, already };
}
