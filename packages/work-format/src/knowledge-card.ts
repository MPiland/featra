/**
 * A hand-in kept on its card (STORY-97, ADR 0067): the `knowledge` field of the card's front matter holds the changes
 * and whether they are written (Edit) or wait for review (Propose edits, STORY-98 and STORY-99). On the card, so it
 * travels with the story's branch and is read from the owner's copy like the rest of the card. And how the Accept view
 * lists them: by file, each change as a short label and its text.
 */
import { parseChanges, type KnowledgeChange } from "./knowledge-change.ts";
import { ADR_DIR, CONTEXT_FILE, ENTRY_FILES, NOTES_FILE } from "./knowledge-files.ts";
import { LOG_FILES } from "./knowledge-log.ts";
import type { KnowledgeGroup } from "./card-view-types.ts";
import type { Card } from "./types.ts";
import { assertNever, isOneOf, isRecord } from "./utils/guards.ts";

/** What the Accept view calls the list. */
export const KNOWLEDGE_COPY = { heading: "Knowledge changes" } as const;

/** The card's front matter field a hand-in is kept in. */
export const KNOWLEDGE_KEY = "knowledge";

/** Written onto the story's branch (Edit), or waiting for the user's review (Propose edits). */
export const HAND_IN_STATES = ["written", "pending"] as const;
export type HandInState = (typeof HAND_IN_STATES)[number];

export interface StoredHandIn {
  state: HandInState;
  changes: KnowledgeChange[];
}

/** The hand-in kept on `card`, or null when it has none, or none Featra can read. */
export function handInOf(card: Pick<Card, "extra">): StoredHandIn | null {
  const raw = card.extra[KNOWLEDGE_KEY];
  if (!isRecord(raw) || !isOneOf(HAND_IN_STATES, raw.state)) return null;
  const changes = parseChanges(raw.changes);
  return changes.ok ? { state: raw.state, changes: changes.value } : null;
}

/** The card with `stored` as its hand-in. */
export const withHandIn = (card: Card, stored: StoredHandIn): Card => ({
  ...card,
  extra: { ...card.extra, [KNOWLEDGE_KEY]: { state: stored.state, changes: stored.changes } },
});

/**
 * What the card keeps after a hand-in of `kept` in state `state`: written changes add to the ones written before,
 * since those are in the files too; a hand-in waiting for review replaces the one before (STORY-98: the next hand-in
 * replaces them).
 */
export function nextHandIn(before: StoredHandIn | null, state: HandInState, kept: KnowledgeChange[]): StoredHandIn {
  const earlier = state === "written" && before?.state === "written" ? before.changes : [];
  return { state, changes: [...earlier, ...kept] };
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

const FILE_ORDER: readonly string[] = [...ENTRY_FILES, ADR_GROUP];

/** The changes by file, in the files' usual order, each file's in the order they were handed in. */
export function knowledgeGroups(changes: readonly KnowledgeChange[]): KnowledgeGroup[] {
  const lines = changes.flatMap(describeChange);
  return FILE_ORDER.flatMap((file) => {
    const mine = lines.filter((l) => l.file === file).map(({ label, text }) => ({ label, text }));
    return mine.length ? [{ file, changes: mine }] : [];
  });
}

/** What the Accept view lists for `card`: its written changes by file, or null when it has none to show. */
export function acceptKnowledge(card: Pick<Card, "extra">): KnowledgeGroup[] | null {
  const stored = handInOf(card);
  if (stored?.state !== "written" || stored.changes.length === 0) return null;
  return knowledgeGroups(stored.changes);
}
