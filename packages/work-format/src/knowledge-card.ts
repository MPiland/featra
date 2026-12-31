/**
 * A hand-in kept on its card (STORY-97, ADR 0067): the `knowledge` field of the card's front matter holds the changes
 * written onto the story's branch (Edit) and, apart from them, the ones waiting for review (Propose edits, STORY-98 and
 * STORY-99), each with its id and the markers of the entries it wrote. On the card, so it travels with the story's
 * branch and is read from the owner's copy like the rest of the card. And how the Accept view lists them: by file, each
 * change as a short label and its text.
 */
import { judgedById, parseStoredChange, type KnowledgeChange } from "./knowledge-change.ts";
import { ADR_DIR, CONTEXT_FILE, ENTRY_FILES, NOTES_FILE } from "./knowledge-files.ts";
import { LOG_FILES } from "./knowledge-log.ts";
import type { ChangeRecord } from "./knowledge-plan.ts";
import type { KnowledgeGroup } from "./card-view-types.ts";
import type { Card } from "./types.ts";
import { assertNever, isRecord } from "./utils/guards.ts";

/** What the Accept view calls the list. */
export const KNOWLEDGE_COPY = { heading: "Knowledge changes" } as const;

/** The card's front matter field a hand-in is kept in. */
export const KNOWLEDGE_KEY = "knowledge";

/**
 * Written onto the story's branch (Edit); waiting for the user's review at Accept (Propose edits); or waiting for it in
 * the Inbox once the work is finished (Read only, or Propose edits with acceptance off: STORY-99).
 */
export type HandInState = "written" | "pending" | "inbox";

/**
 * One change kept on the card: its id, and the markers of the entries it wrote (none while it waits for review). One the
 * Inbox's Approve couldn't write keeps why (`problem`), and waits on (STORY-99).
 */
export interface StoredChange {
  id: string;
  change: KnowledgeChange;
  markers: string[];
  problem?: string;
}

export interface StoredHandIn {
  /** The changes in the files, in the order they were written. */
  written: StoredChange[];
  /** The last hand-in's changes waiting for review. */
  pending: StoredChange[];
  /** The ids of the answers, supersedes, removals and ADRs written, so one handed in again is left out. */
  applied: string[];
  /**
   * The ids of the changes each review was about, kept or not, as they were handed in, once for each: where a merged
   * story's folder is still there, its copy of the card may list them yet (BUG-149, hand-in-merge.ts).
   */
  reviewed?: string[];
  /** Who handed in the waiting changes, as a reader knows them: the entries name them when they are written. */
  from?: string;
  /** The waiting changes are reviewed in the Inbox once the work is finished, not at its Accept (STORY-99). */
  inbox?: true;
}

const strings = (raw: unknown): string[] | null =>
  Array.isArray(raw) && raw.every((s) => typeof s === "string") ? raw.map(String) : null;

/** A stored change, or null when it isn't one Featra can read. */
function storedChange(raw: unknown): StoredChange | null {
  if (!isRecord(raw) || typeof raw.id !== "string") return null;
  const change = parseStoredChange(raw.change);
  const markers = strings(raw.markers ?? []);
  const problem = typeof raw.problem === "string" && raw.problem ? { problem: raw.problem } : {};
  return change && markers ? { id: raw.id, change, markers, ...problem } : null;
}

function storedList(raw: unknown): StoredChange[] | null {
  if (!Array.isArray(raw)) return null;
  const out: StoredChange[] = [];
  for (const item of raw as unknown[]) {
    const one = storedChange(item);
    if (!one) return null;
    out.push(one);
  }
  return out;
}

/**
 * The hand-in kept on `card`, or null when it has none, or none Featra can read. A card gathers changes over many
 * hand-ins, so the lists have no length limit: that is for one hand-in's input.
 */
export function handInOf(card: Pick<Card, "extra">): StoredHandIn | null {
  const raw = card.extra[KNOWLEDGE_KEY];
  if (!isRecord(raw)) return null;
  const written = storedList(raw.written ?? []);
  const pending = storedList(raw.pending ?? []);
  const applied = strings(raw.applied ?? []);
  const reviewed = strings(raw.reviewed) ?? [];
  const over = reviewed.length > 0 ? { reviewed } : {};
  const from = typeof raw.from === "string" ? { from: raw.from } : {};
  const inbox = raw.inbox === true ? { inbox: true as const } : {};
  return written && pending && applied ? { written, pending, applied, ...over, ...from, ...inbox } : null;
}

/** The card with `stored` as its hand-in. */
export const withHandIn = (card: Card, stored: StoredHandIn): Card => ({
  ...card,
  extra: {
    ...card.extra,
    [KNOWLEDGE_KEY]: {
      written: stored.written,
      pending: stored.pending,
      applied: stored.applied,
      ...(stored.reviewed?.length ? { reviewed: stored.reviewed } : {}),
      ...(stored.pending.length > 0 && stored.from !== undefined ? { from: stored.from } : {}),
      ...(stored.pending.length > 0 && stored.inbox ? { inbox: true } : {}),
    },
  },
});

/** The ids of the card's changes left out when handed in again. */
export const appliedIds = (stored: StoredHandIn | null): ReadonlySet<string> => new Set(stored?.applied ?? []);

/** Whether a change only added the entries its markers name, so removing them undoes it whole. */
const onlyAdds = (change: KnowledgeChange) =>
  change.kind === "term" || change.kind === "note"
    ? change.fix !== true
    : change.kind === "question" || (change.kind === "decision" && change.supersedes === undefined);

/**
 * What the card keeps after a hand-in of `records` in state `state`. Written changes add to the ones written before,
 * since those are in the files too, and the ids of answers, supersedes, removals and ADRs are applied (`judgedById`).
 * One that removes an entry the card only added collapses with it: the pair leaves no trace in the list, and the add's
 * id is no longer applied; a removal is judged by its file first, so the same add and removal can be handed in again.
 * Each hand-in's changes waiting for review replace the last ones (STORY-98), with `from`, who handed them in, and
 * leave the written ones as they are; under "inbox" they are marked to be reviewed in the Inbox (STORY-99).
 * Written changes clear the waiting ones: an accept writes those it keeps and drops the rest.
 */
export function nextHandIn(
  before: StoredHandIn | null,
  state: HandInState,
  records: readonly ChangeRecord[],
  from?: string,
): StoredHandIn {
  const prior: StoredHandIn = before ?? { written: [], pending: [], applied: [] };
  const reviewed = prior.reviewed ? { reviewed: prior.reviewed } : {};
  if (state !== "written") {
    const pending = records.map((r) => ({ id: r.id, change: r.change, markers: [] }));
    const inbox = state === "inbox" ? { inbox: true as const } : {};
    return {
      written: prior.written,
      pending,
      applied: prior.applied,
      ...reviewed,
      ...(from === undefined ? {} : { from }),
      ...inbox,
    };
  }
  let written = prior.written;
  const applied = new Set(prior.applied);
  for (const record of records) {
    const adds = record.removed.map((m) => written.find((w) => onlyAdds(w.change) && w.markers.includes(m)));
    if (record.removed.length > 0 && adds.every(Boolean)) {
      written = written.filter((w) => !adds.includes(w));
      for (const add of adds) if (add) applied.delete(add.id);
      // The removal's id stays: handed in again once its entry is gone, it is already done (`planHandIn`).
      applied.add(record.id);
      continue;
    }
    written = [...written, { id: record.id, change: record.change, markers: record.markers }];
    if (judgedById(record.change)) applied.add(record.id);
  }
  return { written, pending: [], applied: [...applied], ...reviewed };
}
/** One line of the Accept view's list. */
interface Described {
  file: string;
  label: string;
  text: string;
}

const ADR_GROUP = `${ADR_DIR}/`;

/** What a change does to each file it touches, as the Accept view says it. */
export function describeChange(change: KnowledgeChange): Described[] {
  switch (change.kind) {
    case "term":
      return [
        {
          file: CONTEXT_FILE,
          label: change.fix ? "Corrected term" : "New term",
          text: `${change.term} — ${change.definition}`,
        },
      ];
    case "note":
      return [
        {
          file: NOTES_FILE,
          label: change.fix ? "Corrected note" : "New note",
          text: `${change.topic} — ${change.note}`,
        },
      ];
    case "decision":
      return [
        { file: LOG_FILES.decision, label: "New decision", text: change.decision },
        ...(change.supersedes ? [{ file: LOG_FILES.decision, label: "Superseded", text: change.supersedes }] : []),
      ];
    case "question":
      return [{ file: LOG_FILES.question, label: "New question", text: change.question }];
    case "answer":
      return [
        { file: LOG_FILES.question, label: "Answered", text: change.question },
        { file: LOG_FILES.decision, label: "New decision", text: change.answer },
      ];
    case "adr":
      return [{ file: ADR_GROUP, label: "New ADR", text: change.title }];
    case "remove":
      return [{ file: change.file, label: "Removed", text: change.entry }];
    default:
      return assertNever(change);
  }
}

/** The order the Accept view lists files in: the entry files, then the ADRs. */
export const KNOWLEDGE_FILE_ORDER: readonly string[] = [...ENTRY_FILES, ADR_GROUP];

/** The changes by file, in the files' usual order, each file's in the order they were handed in. */
export function knowledgeGroups(changes: readonly KnowledgeChange[]): KnowledgeGroup[] {
  const lines = changes.flatMap(describeChange);
  return KNOWLEDGE_FILE_ORDER.flatMap((file) => {
    const mine = lines.filter((l) => l.file === file).map(({ label, text }) => ({ label, text }));
    return mine.length ? [{ file, changes: mine }] : [];
  });
}

/** What the Accept view lists for `card`: its written changes by file, or null when it has none to show. */
export function acceptKnowledge(card: Pick<Card, "extra">): KnowledgeGroup[] | null {
  const written = handInOf(card)?.written ?? [];
  return written.length === 0 ? null : knowledgeGroups(written.map((w) => w.change));
}
