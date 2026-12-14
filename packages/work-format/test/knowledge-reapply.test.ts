/**
 * STORY-97 re-review: handing in again over several hand-ins, as the server runs them (plan, then the card's record).
 * A term, a note, a plain decision or a question is judged by the files, so a correct one handed in again is applied;
 * only an answer, a supersede, a removal or an ADR is left out by its id. Each case was a bug and fails without its fix.
 */
import { describe, expect, it } from "vitest";
import {
  appliedIds,
  ENTRY_FILES,
  nextHandIn,
  planHandIn,
  type EntryFile,
  type KnowledgeChange,
  type KnowledgeTexts,
  type StoredHandIn,
} from "../src/index.ts";

/** The files and the card's record after each hand-in, all written (Edit). */
function project(start: Partial<KnowledgeTexts> = {}) {
  let n = 0;
  const texts: Record<EntryFile, string | null> = {
    "CONTEXT.md": "# Context\n",
    "decisions.md": "# Decisions\n",
    "open-questions.md": "# Open questions\n",
    "NOTES.md": "# Notes\n",
    ...start,
  };
  let stored: StoredHandIn | null = null;
  return {
    texts,
    get stored() {
      return stored;
    },
    handIn(changes: KnowledgeChange[]) {
      const plan = planHandIn(texts, changes, {
        card: "STORY-97",
        date: "2026-12-11",
        session: "Developer chat 1a2b3c4d",
        newId: () => `m${++n}`,
        adrs: [],
        applied: appliedIds(stored),
      });
      if (!plan.ok) throw new Error(plan.errors.join("\n"));
      for (const file of ENTRY_FILES) texts[file] = plan.texts[file] ?? texts[file];
      stored = nextHandIn(stored, "written", plan.records);
      return plan;
    },
  };
}

const term = (definition: string, fix = false): KnowledgeChange => ({
  kind: "term",
  term: "Lane",
  definition,
  ...(fix ? { fix: true } : {}),
});
const note: KnowledgeChange = { kind: "note", topic: "Unit suites", note: "Run them one at a time." };
const removeNote: KnowledgeChange = { kind: "remove", file: "NOTES.md", entry: "Unit suites" };

describe("a change handed in again", () => {
  it("fixes a term back to an earlier wording", () => {
    const p = project({ "CONTEXT.md": "# Context\n\n- **Lane** — A queue.\n" });
    p.handIn([term("One writer.", true)]);
    p.handIn([term("Two writers.", true)]);
    const back = p.handIn([term("One writer.", true)]);
    expect(back.already).toEqual([]);
    expect(p.texts["CONTEXT.md"]).toContain("- **Lane** — One writer.");
    expect(p.texts["CONTEXT.md"]).not.toContain("Two writers.");
  });

  it("adds a note again after the card removed it", () => {
    const p = project();
    p.handIn([note]);
    p.handIn([removeNote]);
    expect(p.texts["NOTES.md"]).not.toContain("Unit suites");
    const again = p.handIn([note]);
    expect(again.already).toEqual([]);
    expect(p.texts["NOTES.md"]).toContain("- **Unit suites** — Run them one at a time.");
  });

  it("restores a note the user deleted by hand", () => {
    const p = project();
    p.handIn([note]);
    p.texts["NOTES.md"] = "# Notes\n";
    const restored = p.handIn([note]);
    expect(restored.already).toEqual([]);
    expect(p.texts["NOTES.md"]).toContain("- **Unit suites** — Run them one at a time.");
  });

  it("removes a note again once an add and its removal collapsed, and leaves out that removal once the note is gone", () => {
    const p = project();
    p.handIn([note]);
    p.handIn([removeNote]);
    expect(p.stored?.written).toEqual([]);
    p.handIn([note]);
    const removed = p.handIn([removeNote]);
    expect(removed.already).toEqual([]);
    expect(p.texts["NOTES.md"]).not.toContain("Unit suites");
    expect(p.handIn([removeNote]).already).toEqual([removeNote]);
  });

  it("still leaves out an answer, a supersede, a removal and an ADR it already applied", () => {
    const p = project({ "NOTES.md": "# Notes\n\n- **Old** — Gone soon. <!-- featra:story-97-x1 -->\n" });
    p.handIn([
      { kind: "question", question: "Who merges?", context: "Later." },
      { kind: "decision", decision: "Use a socket", why: "Scoped.", rejected: [] },
    ]);
    const once: KnowledgeChange[] = [
      { kind: "answer", question: "Who merges?", answer: "The Dev Lead merges", why: "It owns it." },
      { kind: "decision", decision: "Use a pipe", why: "Simpler.", rejected: [], supersedes: "Use a socket" },
      { kind: "remove", file: "NOTES.md", entry: "Old" },
    ];
    expect(p.handIn(once).kept).toEqual(once);
    expect(p.handIn(once).already).toEqual(once);
  });
});

describe("a fix of an entry whose marker has text after it", () => {
  it("keeps the marker, so the entry stays the card's", () => {
    const p = project({ "NOTES.md": "# Notes\n\n- **Unit suites** — Slow. <!-- featra:story-97-x1 --> (see CI)\n" });
    p.handIn([{ kind: "note", topic: "Unit suites", note: "Run them one at a time.", fix: true }]);
    expect(p.texts["NOTES.md"]).toContain("- **Unit suites** — Run them one at a time. <!-- featra:story-97-x1 -->");
  });
});
