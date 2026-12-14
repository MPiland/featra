import { describe, expect, it } from "vitest";
import {
  newKnowledgeFile,
  PLAN_MESSAGES,
  planHandIn,
  type KnowledgeChange,
  type KnowledgeTexts,
  type PlanContext,
} from "../src/index.ts";

const ids = () => {
  let n = 0;
  return () => `id${++n}`;
};
const ctx = (extra: Partial<PlanContext> = {}): PlanContext => ({
  card: "STORY-97",
  date: "2026-12-10",
  session: "Developer chat 1a2b3c4d",
  newId: ids(),
  adrs: [
    { name: "0001-first.md", title: "First" },
    { name: "0066-last.md", title: "Last" },
  ],
  ...extra,
});
const files = (extra: Partial<Record<keyof KnowledgeTexts, string | null>> = {}): KnowledgeTexts => ({
  "CONTEXT.md": "# Context\n\n- **Card** — A unit of work.\n",
  "decisions.md":
    "# Decisions\n\n- 2026-01-01 — Use a socket <!-- featra:story-1-aa -->\n  - Why: Scoped.\n  - Card: STORY-1\n",
  "open-questions.md":
    "# Open questions\n\n- 2026-01-02 — Who reviews? <!-- featra:q1 -->\n  - Context: Under propose.\n",
  "NOTES.md": null,
  ...extra,
});
const plan = (changes: KnowledgeChange[], texts = files(), context = ctx()) => planHandIn(texts, changes, context);
const ok = (p: ReturnType<typeof planHandIn>) => {
  if (!p.ok) throw new Error(p.errors.join("\n"));
  return p;
};

describe("adding entries at hand-in", () => {
  it("adds a term to CONTEXT.md with this card's marker", () => {
    const p = ok(plan([{ kind: "term", term: "Hand-in", definition: "What a session learned." }]));
    expect(p.texts["CONTEXT.md"]).toBe(
      "# Context\n\n- **Card** — A unit of work.\n- **Hand-in** — What a session learned. <!-- featra:story-97-id1 -->\n",
    );
  });

  it("creates NOTES.md from its header when it is missing", () => {
    const p = ok(plan([{ kind: "note", topic: "Unit suites", note: "Run them one at a time." }]));
    expect(p.texts["NOTES.md"]).toBe(
      `${newKnowledgeFile("NOTES.md")}\n- **Unit suites** — Run them one at a time. <!-- featra:story-97-id1 -->\n`,
    );
  });

  it("adds a decision and a question logged by the card", () => {
    const p = ok(
      plan([
        { kind: "decision", decision: "Keep it on the card", why: "It travels.", rejected: ["A file"] },
        { kind: "question", question: "Who merges?", context: "After acceptance." },
      ]),
    );
    expect(p.texts["decisions.md"]).toContain(
      "- 2026-12-10 — Keep it on the card <!-- featra:story-97-id1 -->\n  - Why: It travels.\n  - Rejected: A file\n" +
        "  - Session: Developer chat 1a2b3c4d\n  - Card: STORY-97\n",
    );
    expect(p.texts["open-questions.md"]).toContain("- 2026-12-10 — Who merges? <!-- featra:story-97-id2 -->");
  });

  it("moves an answered question to decisions.md", () => {
    const p = ok(plan([{ kind: "answer", question: "who reviews?", answer: "The user reviews", why: "They accept." }]));
    expect(p.texts["open-questions.md"]).toBe("# Open questions\n");
    expect(p.texts["decisions.md"]).toContain(
      "- 2026-12-10 — The user reviews <!-- featra:story-97-id1 -->\n  - Why: They accept.\n" +
        "  - Session: Developer chat 1a2b3c4d\n  - Card: STORY-97\n  - Answers: Who reviews?\n",
    );
  });

  it("numbers a new ADR after the last one, in the project's ADR shape", () => {
    const adr = {
      kind: "adr",
      title: "Hand-ins: kept on the card",
      context: "C.",
      decision: "D.",
      consequences: "E.",
    } as const;
    const p = ok(plan([adr]));
    expect(p.texts["docs/adr/0067-hand-ins-kept-on-the-card.md"]).toBe(
      "# 0067 — Hand-ins: kept on the card\n\nDate: 2026-12-10 · Status: proposed\n\n## Context\n\nC.\n\n" +
        "## Decision\n\nD.\n\n## Consequences\n\nE.\n",
    );
  });

  it("keeps a file's own line endings", () => {
    const p = ok(
      plan(
        [{ kind: "term", term: "B", definition: "Two." }],
        files({ "CONTEXT.md": "# Context\r\n\r\n- **A** — One.\r\n" }),
      ),
    );
    expect(p.texts["CONTEXT.md"]).toBe(
      "# Context\r\n\r\n- **A** — One.\r\n- **B** — Two. <!-- featra:story-97-id1 -->\r\n",
    );
  });
});

describe("facts already logged", () => {
  it("are not added again, from the file or from earlier in the same list", () => {
    const p = ok(
      plan([
        { kind: "term", term: "card", definition: "Again." },
        { kind: "decision", decision: "Use a  socket", why: "Again.", rejected: [] },
        { kind: "question", question: "Who reviews?", context: "Again." },
        { kind: "note", topic: "Once", note: "First." },
        { kind: "note", topic: "once", note: "Second." },
      ]),
    );
    expect(p.already.map((c) => c.kind)).toEqual(["term", "decision", "question", "note"]);
    expect(p.kept).toEqual([{ kind: "note", topic: "Once", note: "First." }]);
    expect(Object.keys(p.texts)).toEqual(["NOTES.md"]);
  });
});

describe("fixing a term or note in place", () => {
  it("replaces the entry where it is and keeps its marker", () => {
    const context = "# Context\n\n- **Card** — Old. <!-- featra:story-2-x -->\n- **Lane** — Kept.\n";
    const p = ok(
      plan(
        [{ kind: "term", term: "Card", definition: "A unit of work.", fix: true }],
        files({ "CONTEXT.md": context }),
      ),
    );
    expect(p.texts["CONTEXT.md"]).toBe(
      "# Context\n\n- **Card** — A unit of work. <!-- featra:story-2-x -->\n- **Lane** — Kept.\n",
    );
  });

  it("refuses to fix what isn't there", () => {
    expect(plan([{ kind: "note", topic: "Ghost", note: "Boo.", fix: true }])).toEqual({
      ok: false,
      errors: [PLAN_MESSAGES.missing(1, `"Ghost"`, "NOTES.md")],
    });
  });
});

describe("superseding a decision", () => {
  it("adds the new entry naming the old one and marks the old one superseded", () => {
    const p = ok(
      plan([{ kind: "decision", decision: "Use a pipe", why: "Simpler.", rejected: [], supersedes: "story-1-aa" }]),
    );
    expect(p.texts["decisions.md"]).toBe(
      "# Decisions\n\n- 2026-01-01 — Use a socket <!-- featra:story-1-aa -->\n  - Why: Scoped.\n  - Card: STORY-1\n" +
        "  - Superseded by: Use a pipe (2026-12-10)\n" +
        "- 2026-12-10 — Use a pipe <!-- featra:story-97-id1 -->\n  - Why: Simpler.\n  - Session: Developer chat 1a2b3c4d\n" +
        "  - Card: STORY-97\n  - Supersedes: Use a socket\n",
    );
  });

  it("refuses one already superseded", () => {
    const twice: KnowledgeChange[] = [
      { kind: "decision", decision: "Use a pipe", why: "A.", rejected: [], supersedes: "Use a socket" },
      { kind: "decision", decision: "Use a queue", why: "B.", rejected: [], supersedes: "Use a socket" },
    ];
    expect(plan(twice)).toEqual({ ok: false, errors: [PLAN_MESSAGES.superseded(2, `"Use a socket"`)] });
  });
});

describe("removing an entry", () => {
  const notes =
    "# Notes\n\n- **Mine** — Wrong. <!-- featra:story-97-old -->\n- **Theirs** — Right. <!-- featra:story-3-x -->\n";

  it("removes one of this card's own entries", () => {
    const p = ok(plan([{ kind: "remove", file: "NOTES.md", entry: "Mine" }], files({ "NOTES.md": notes })));
    expect(p.texts["NOTES.md"]).toBe("# Notes\n\n- **Theirs** — Right. <!-- featra:story-3-x -->\n");
  });

  it("removes a decision whose Card line names this card", () => {
    const decisions = "# Decisions\n\n- 2026-01-01 — Mine <!-- featra:ab12 -->\n  - Why: A.\n  - Card: STORY-97\n";
    const p = ok(plan([{ kind: "remove", file: "decisions.md", entry: "ab12" }], files({ "decisions.md": decisions })));
    expect(p.texts["decisions.md"]).toBe("# Decisions\n");
  });

  it("refuses another card's entry, and one written by hand, and changes nothing", () => {
    const changes: KnowledgeChange[] = [
      { kind: "term", term: "New", definition: "Would be added." },
      { kind: "remove", file: "NOTES.md", entry: "Theirs" },
      { kind: "remove", file: "CONTEXT.md", entry: "Card" },
    ];
    expect(plan(changes, files({ "NOTES.md": notes }))).toEqual({
      ok: false,
      errors: [
        PLAN_MESSAGES.notOwn(2, `"Theirs"`, "NOTES.md", "STORY-97"),
        PLAN_MESSAGES.notOwn(3, `"Card"`, "CONTEXT.md", "STORY-97"),
      ],
    });
  });

  it("asks for the marker when two entries share a name", () => {
    const twice = "# Notes\n\n- **Same** — A. <!-- featra:story-97-a -->\n- **Same** — B. <!-- featra:story-97-b -->\n";
    expect(plan([{ kind: "remove", file: "NOTES.md", entry: "Same" }], files({ "NOTES.md": twice }))).toEqual({
      ok: false,
      errors: [PLAN_MESSAGES.ambiguous(1, `entry "Same"`, "NOTES.md")],
    });
    const p = ok(plan([{ kind: "remove", file: "NOTES.md", entry: "story-97-b" }], files({ "NOTES.md": twice })));
    expect(p.texts["NOTES.md"]).toBe("# Notes\n\n- **Same** — A. <!-- featra:story-97-a -->\n");
  });
});
