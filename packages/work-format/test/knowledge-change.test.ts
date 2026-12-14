import { describe, expect, it } from "vitest";
import { HAND_IN_LIMITS, HAND_IN_MESSAGES, isKnowledgePath, knowledgeFile, parseHandIn } from "../src/index.ts";

const one = (change: unknown) => parseHandIn({ changes: [change] });

describe("the knowledge files a hand-in may name", () => {
  it("names the four entry files and ADRs directly in docs/adr", () => {
    expect(knowledgeFile("CONTEXT.md")).toBe("CONTEXT.md");
    expect(knowledgeFile("decisions.md")).toBe("decisions.md");
    expect(knowledgeFile("open-questions.md")).toBe("open-questions.md");
    expect(knowledgeFile(" ./NOTES.md ")).toBe("NOTES.md");
    expect(knowledgeFile("docs\\adr\\0007-use-a-socket.md")).toBe("docs/adr/0007-use-a-socket.md");
  });

  it("never names CLAUDE.md, AGENTS.md, another file or a path that climbs out", () => {
    for (const path of [
      "CLAUDE.md",
      "AGENTS.md",
      "README.md",
      "src/CONTEXT.md",
      "../CONTEXT.md",
      "docs/adr/../../CLAUDE.md",
      "docs/adr/nested/0001-x.md",
      "/CONTEXT.md",
      "docs/adr/README.txt",
      42,
    ])
      expect(knowledgeFile(path)).toBeNull();
  });
});

describe("where a link may take a hand-in's write", () => {
  it("lands on a knowledge file in the project, whatever its case or folder", () => {
    for (const path of [
      "NOTES.md",
      "context.md",
      "docs/open-questions.md",
      "Docs/ADR/0002-a.md",
      "docs/adr/README.md",
    ]) {
      expect(isKnowledgePath(path)).toBe(true);
    }
  });

  it("never on CLAUDE.md, AGENTS.md, another file, or out of the project", () => {
    for (const path of [
      "CLAUDE.md",
      "claude.md",
      "docs/AGENTS.md",
      "README.md",
      "docs/adr/x/0001-a.md",
      "../NOTES.md",
    ]) {
      expect(isKnowledgePath(path)).toBe(false);
    }
  });
});

describe("what hand_in_knowledge takes", () => {
  it("takes every kind of change, each on one line", () => {
    const changes = [
      { kind: "term", term: " Hand-in ", definition: "What a\nsession learned." },
      { kind: "note", topic: "Unit suites", note: "Run them one at a time.", fix: true },
      { kind: "decision", decision: "Keep it on the card", why: "It travels with the branch.", rejected: ["A file"] },
      { kind: "decision", decision: "New way", why: "Better.", supersedes: "Old way" },
      { kind: "question", question: "Who reviews?", context: "Under propose." },
      { kind: "answer", question: "Who reviews?", answer: "The user", why: "They accept." },
      { kind: "adr", title: "Hand-ins", context: "Why.\n\nMore.", decision: "What.", consequences: "So." },
      { kind: "remove", file: "NOTES.md", entry: "story-97-abc" },
    ];
    expect(parseHandIn({ card: "story-97", changes })).toEqual({
      ok: true,
      value: {
        card: "STORY-97",
        changes: [
          { kind: "term", term: "Hand-in", definition: "What a session learned." },
          { kind: "note", topic: "Unit suites", note: "Run them one at a time.", fix: true },
          {
            kind: "decision",
            decision: "Keep it on the card",
            why: "It travels with the branch.",
            rejected: ["A file"],
          },
          { kind: "decision", decision: "New way", why: "Better.", rejected: [], supersedes: "Old way" },
          { kind: "question", question: "Who reviews?", context: "Under propose." },
          { kind: "answer", question: "Who reviews?", answer: "The user", why: "They accept." },
          { kind: "adr", title: "Hand-ins", context: "Why.\n\nMore.", decision: "What.", consequences: "So." },
          { kind: "remove", file: "NOTES.md", entry: "story-97-abc" },
        ],
      },
    });
  });

  it("takes an empty list, and a story session leaves the card out", () => {
    expect(parseHandIn({ changes: [] })).toEqual({ ok: true, value: { changes: [] } });
  });

  it("refuses a missing list, too many changes, an unknown kind and a bad card", () => {
    expect(parseHandIn({})).toEqual({ ok: false, error: HAND_IN_MESSAGES.notList });
    const many = Array.from({ length: HAND_IN_LIMITS.changes + 1 }, () => ({ kind: "question" }));
    expect(parseHandIn({ changes: many })).toEqual({ ok: false, error: HAND_IN_MESSAGES.tooMany });
    expect(one({ kind: "rewrite" })).toEqual({ ok: false, error: HAND_IN_MESSAGES.kind(1) });
    expect(parseHandIn({ card: "nope", changes: [] })).toEqual({ ok: false, error: HAND_IN_MESSAGES.card });
  });

  it("says which change is missing what", () => {
    expect(
      parseHandIn({
        changes: [
          { kind: "term", term: "A", definition: "B" },
          { kind: "term", term: "C" },
        ],
      }),
    ).toEqual({ ok: false, error: HAND_IN_MESSAGES.field(2, `"definition" is required: give it as text.`) });
  });

  it("keeps fix to terms and notes", () => {
    expect(one({ kind: "decision", decision: "A", why: "B", fix: true })).toEqual({
      ok: false,
      error: HAND_IN_MESSAGES.fixOnly(1),
    });
  });

  it("strips markers a session writes itself, so it can't claim another card's entry", () => {
    expect(one({ kind: "term", term: "A <!-- featra:story-1-x -->", definition: "B" })).toEqual({
      ok: true,
      value: { changes: [{ kind: "term", term: "A", definition: "B" }] },
    });
  });

  it("refuses to remove from CLAUDE.md, AGENTS.md or any other file, and an ADR", () => {
    for (const file of ["CLAUDE.md", "AGENTS.md", "package.json", "../decisions.md"])
      expect(one({ kind: "remove", file, entry: "x" })).toEqual({ ok: false, error: HAND_IN_MESSAGES.file(1) });
    expect(one({ kind: "remove", file: "docs/adr/0001-x.md", entry: "x" })).toEqual({
      ok: false,
      error: HAND_IN_MESSAGES.adrFile(1),
    });
  });
});
