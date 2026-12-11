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
  type KnowledgeChange,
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

describe("a hand-in kept on its card", () => {
  it("round-trips through the card's front matter", () => {
    const written = serializeCard(withHandIn(card(), { state: "pending", changes }));
    expect(handInOf(parseCard(written, "STORY-97-promote-facts-at-hand-in.md"))).toEqual({ state: "pending", changes });
  });

  it("is none when the card has none, or one Featra can't read", () => {
    expect(handInOf(card())).toBeNull();
    expect(handInOf({ extra: { [KNOWLEDGE_KEY]: { state: "written", changes: "lots" } } })).toBeNull();
    expect(handInOf({ extra: { [KNOWLEDGE_KEY]: { state: "maybe", changes: [] } } })).toBeNull();
  });

  it("adds written changes to those written before; a pending list replaces the one before", () => {
    const first = changes.slice(0, 1);
    const second = changes.slice(1, 2);
    expect(nextHandIn({ state: "written", changes: first }, "written", second)).toEqual({
      state: "written",
      changes: [...first, ...second],
    });
    expect(nextHandIn({ state: "pending", changes: first }, "pending", second)).toEqual({
      state: "pending",
      changes: second,
    });
    expect(nextHandIn({ state: "pending", changes: first }, "written", second)).toEqual({
      state: "written",
      changes: second,
    });
  });
});

describe("what the Accept view lists", () => {
  it("groups written changes by file, in the files' usual order", () => {
    expect(acceptKnowledge({ extra: { [KNOWLEDGE_KEY]: { state: "written", changes } } })).toEqual([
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
    expect(acceptKnowledge({ extra: { [KNOWLEDGE_KEY]: { state: "written", changes: [] } } })).toBeNull();
    expect(acceptKnowledge({ extra: { [KNOWLEDGE_KEY]: { state: "pending", changes } } })).toBeNull();
  });
});

// A regression: the window reads every card view through normalizeCardView, which dropped the list, so the Accept view
// never showed it.
describe("the view the window gets", () => {
  it("keeps the Accept view's list, and drops what isn't one", () => {
    const knowledge = acceptKnowledge({ extra: { [KNOWLEDGE_KEY]: { state: "written", changes } } });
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
