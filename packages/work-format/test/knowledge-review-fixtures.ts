/** STORY-98: the knowledge changes and hand-ins the review tests share; built with work-format's own constructors. */
import {
  changeId,
  nextHandIn,
  type Card,
  type ChangeRecord,
  type KnowledgeChange,
  type StoredHandIn,
} from "../src/index.ts";
import { moves, story } from "./fixtures.ts";

/** One kind of change, so a test can spread it with that kind's fields. */
type Of<K extends KnowledgeChange["kind"]> = Extract<KnowledgeChange, { kind: K }>;

export const TERM: Of<"term"> = { kind: "term", term: "Hand-in", definition: "What a session learned." };
export const NOTE: Of<"note"> = { kind: "note", topic: "Unit suites", note: "Run them one at a time." };
export const DECISION: Of<"decision"> = {
  kind: "decision",
  decision: "Use a socket",
  why: "It is live.",
  rejected: [],
};
export const records = (changes: KnowledgeChange[]): ChangeRecord[] =>
  changes.map((change) => ({ id: changeId(change), change, markers: [], removed: [] }));
/** The hand-in of `changes`, waiting for review, by `from`. */
export const waitingOn = (changes: KnowledgeChange[], from = "Developer (STORY-1)"): StoredHandIn =>
  nextHandIn(null, "pending", records(changes), from);
export const inAcceptance = (): Card =>
  moves(story("STORY-1", "FEAT-1"), [1, "In Progress"], [2, "In Review"], [3, "Acceptance"]);
