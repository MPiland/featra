import { describe, expect, it } from "vitest";
import {
  acceptKnowledge,
  handInOf,
  KNOWLEDGE_KEY,
  nextHandIn,
  normalizeCardView,
  parseCard,
  serializeCard,
  withHandIn,
  changeId,
  type ChangeRecord,
  type KnowledgeChange,
  type StoredChange,
} from "../src/index.ts";

const STORY = `---
id: STORY-97
type: story
title: Promote facts at hand-in
status: In Progress
parent: FEAT-12
---

## Acceptance criteria

- [ ] It works.
`;

const changes: KnowledgeChange[] = [
  { kind: "note", topic: "Unit suites", note: "One at a time." },
  { kind: "answer", question: "Who reviews?", answer: "The user", why: "They accept." },
  { kind: "term", term: "Hand-in", definition: "What a session learned.", fix: true },
  { kind: "adr", title: "Hand-ins", context: "C.", decision: "D.", consequences: "E." },
  { kind: "decision", decision: "Use a pipe", why: "Simpler.", rejected: [], supersedes: "Use a socket" },
  { kind: "remove", file: "NOTES.md", entry: "Old note" },
];

const card = () => parseCard(STORY, "STORY-97-promote-facts-at-hand-in.md");
/** Each change as a kept one: its own id, and a marker for each. */
const stored = (list: readonly KnowledgeChange[]): StoredChange[] =>
  list.map((change, i) => ({ id: changeId(change), change, markers: [`story-97-m${i}`] }));
const record = (change: KnowledgeChange, markers: string[] = [], removed: string[] = []): ChangeRecord => ({
  id: changeId(change),
  change,
  markers,
  removed,
});
const written = (list: readonly KnowledgeChange[]) => ({
  [KNOWLEDGE_KEY]: { written: stored(list), pending: [], applied: [] },
});

describe("a hand-in kept on its card", () => {
  it("round-trips through the card's front matter", () => {
    const kept = { written: stored(changes.slice(0, 2)), pending: stored(changes.slice(2)), applied: ["k1"] };
    const text = serializeCard(withHandIn(card(), kept));
    expect(handInOf(parseCard(text, "STORY-97-promote-facts-at-hand-in.md"))).toEqual(kept);
  });

  it("is none when the card has none, or one Featra can't read", () => {
    expect(handInOf(card())).toBeNull();
    expect(handInOf({ extra: { [KNOWLEDGE_KEY]: { written: "lots" } } })).toBeNull();
    expect(handInOf({ extra: { [KNOWLEDGE_KEY]: { written: [{ id: "k1", change: { kind: "maybe" } }] } } })).toBeNull();
  });

  // A regression (STORY-97 review): the stored list was read with the limit of one hand-in's input, so a card that
  // gathered more than 30 changes over its hand-ins had none Featra could read.
  it("reads a list longer than one hand-in may be", () => {
    const many: KnowledgeChange[] = Array.from({ length: 35 }, (_, i) => ({
      kind: "note",
      topic: `T${i}`,
      note: "N.",
    }));
    expect(handInOf({ extra: written(many) })?.written).toHaveLength(35);
  });

  it("adds written changes to those written before, applied by id; a pending list replaces the one before", () => {
    const [one, two] = [changes[0] as KnowledgeChange, changes[1] as KnowledgeChange];
    const first = { written: stored([one]), pending: [], applied: [changeId(one)] };
    expect(nextHandIn(first, "written", [record(two, ["story-97-m9"])])).toEqual({
      written: [...stored([one]), { id: changeId(two), change: two, markers: ["story-97-m9"] }],
      pending: [],
      applied: [changeId(one), changeId(two)],
    });
    const waiting = { written: [], pending: stored([one]), applied: [] };
    expect(nextHandIn(waiting, "pending", [record(two)])).toEqual({
      written: [],
      pending: [{ id: changeId(two), change: two, markers: [] }],
      applied: [],
    });
  });

  // STORY-98: switching Edit to Propose edits keeps the record of what was already written.
  it("keeps the written changes when the next hand-in waits for review", () => {
    const [one, two] = [changes[0] as KnowledgeChange, changes[1] as KnowledgeChange];
    const before = { written: stored([one]), pending: [], applied: [changeId(one)] };
    expect(nextHandIn(before, "pending", [record(two)])).toEqual({
      written: stored([one]),
      pending: [{ id: changeId(two), change: two, markers: [] }],
      applied: [changeId(one)],
    });
  });

  it("takes a removal of an entry the card only added out of the list, with the add", () => {
    const note: KnowledgeChange = { kind: "note", topic: "Unit suites", note: "One at a time." };
    const remove: KnowledgeChange = { kind: "remove", file: "NOTES.md", entry: "Unit suites" };
    const before = nextHandIn(null, "written", [record(note, ["story-97-a"])]);
    const after = nextHandIn(before, "written", [record(remove, [], ["story-97-a"])]);
    expect(after.written).toEqual([]);
    // STORY-97 re-review: the add's id goes with the pair; the removal's stays, judged by its file first.
    expect(after.applied).toEqual([changeId(remove)]);
    const fix: KnowledgeChange = { kind: "note", topic: "Unit suites", note: "Two.", fix: true };
    const fixed = nextHandIn(null, "written", [record(fix, [])]);
    const kept = nextHandIn(fixed, "written", [record(remove, [], ["story-97-hand"])]);
    expect(kept.written.map((w) => w.change)).toEqual([fix, remove]);
  });
});
describe("what the Accept view lists", () => {
  it("groups written changes by file, in the files' usual order", () => {
    expect(acceptKnowledge({ extra: written(changes) })).toEqual([
      { file: "CONTEXT.md", changes: [{ label: "Corrected term", text: "Hand-in — What a session learned." }] },
      {
        file: "decisions.md",
        changes: [
          { label: "New decision", text: "The user" },
          { label: "New decision", text: "Use a pipe" },
          { label: "Superseded", text: "Use a socket" },
        ],
      },
      { file: "open-questions.md", changes: [{ label: "Answered", text: "Who reviews?" }] },
      {
        file: "NOTES.md",
        changes: [
          { label: "New note", text: "Unit suites — One at a time." },
          { label: "Removed", text: "Old note" },
        ],
      },
      { file: "docs/adr/", changes: [{ label: "New ADR", text: "Hand-ins" }] },
    ]);
  });

  it("shows nothing when there are no changes, or they aren't written yet", () => {
    expect(acceptKnowledge(card())).toBeNull();
    expect(acceptKnowledge({ extra: written([]) })).toBeNull();
    expect(
      acceptKnowledge({ extra: { [KNOWLEDGE_KEY]: { written: [], pending: stored(changes), applied: [] } } }),
    ).toBeNull();
  });
});

// A regression: the window reads every card view through normalizeCardView, which dropped the list, so the Accept view
// never showed it.
describe("the view the window gets", () => {
  it("keeps the Accept view's list, and drops what isn't one", () => {
    const knowledge = acceptKnowledge({ extra: written(changes) });
    expect(normalizeCardView({ id: "STORY-97", knowledge })?.knowledge).toEqual(knowledge);
    expect(normalizeCardView({ id: "STORY-97" })).not.toHaveProperty("knowledge");
    expect(normalizeCardView({ id: "STORY-97", knowledge: "lots" })).not.toHaveProperty("knowledge");
    expect(normalizeCardView({ id: "STORY-97", knowledge: [] })).not.toHaveProperty("knowledge");
    expect(
      normalizeCardView({ id: "STORY-97", knowledge: [{ file: "NOTES.md", changes: [{ label: 1, text: "x" }] }] })
        ?.knowledge,
    ).toEqual([{ file: "NOTES.md", changes: [{ label: "", text: "x" }] }]);
  });
});
