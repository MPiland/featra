/**
 * STORY-99: a merged story's knowledge changes, reviewed in the Inbox; a bug's wait on its card until it is done
 * (STORY-100). The rules over the changes and the
 * card, run for real; only the card data and the files' texts are built here (fixtures call work-format's own
 * constructors).
 */
import { describe, expect, it } from "vitest";
import {
  appendHistory,
  approveHandIn,
  changeId,
  dismissedHandIn,
  EMPTY_INBOX,
  finishedWork,
  handInOf,
  KNOWLEDGE_INBOX_COPY,
  KNOWLEDGE_INBOX_MESSAGES,
  KNOWLEDGE_REVIEW_MESSAGES,
  knowledgeItemOf,
  nextHandIn,
  normalizeInbox,
  planHandIn,
  problemsByChange,
  reviewItems,
  reviewWaits,
  unnumbered,
  waitsForInbox,
  withHandIn,
  CANCELLED,
  type Card,
  type KnowledgeChange,
  type KnowledgeTexts,
  type PlanContext,
  type StoredHandIn,
} from "../src/index.ts";
import { at, config, feature, moves, story } from "./fixtures.ts";
import { NOTE, records, TERM } from "./knowledge-review-fixtures.ts";

const GONE: KnowledgeChange = { kind: "remove", file: "NOTES.md", entry: "Gone" };
const inInbox = (changes: KnowledgeChange[]): StoredHandIn =>
  nextHandIn(null, "inbox", records(changes), "Developer (STORY-1)");
const merged = (card: Card): Card =>
  appendHistory(card, { at: at(9), field: "merged", from: null, to: "feature/1-x", by: "system" });
const inProgress = () => moves(story("STORY-1", "FEAT-1"), [1, "In Progress"]);
const bug = () => moves(story("BUG-1", "FEAT-1", { type: "bug" }), [1, "In Progress"]);
const ctx = (): PlanContext => {
  let n = 0;
  return { card: "STORY-1", date: "2026-12-11", session: "Developer (STORY-1)", newId: () => `id${++n}`, adrs: [] };
};
const FILES: KnowledgeTexts = {
  "CONTEXT.md": "# Context\n\n- **Card** — A unit of work.\n",
  "decisions.md": null,
  "open-questions.md": null,
  "NOTES.md": null,
};
const keepAll = (changes: KnowledgeChange[]) => changes.map((c) => ({ id: changeId(c), keep: true }));

describe("a hand-in kept for the Inbox", () => {
  it("waits on the card marked for the Inbox, and holds back neither Accept nor the merge", () => {
    const stored = inInbox([TERM, NOTE]);
    expect(stored).toMatchObject({ written: [], inbox: true });
    expect(stored.pending.map((p) => p.change)).toEqual([TERM, NOTE]);
    const card = withHandIn(inProgress(), stored);
    expect(handInOf(card)).toEqual(stored);
    expect(reviewWaits(card)).toBe(false);
    expect(reviewWaits(withHandIn(inProgress(), nextHandIn(null, "pending", records([TERM]))))).toBe(true);
  });
});

describe("finished work", () => {
  // Spec change (STORY-99 review): Done alone no longer finishes a story. Spec change (STORY-100): a Done bug is
  // finished; this case expected `false` for it, as a bug couldn't reach Done.
  it("is a story merged into its feature, or a bug that is done; not a story only Done, nor anything else", () => {
    expect(finishedWork(inProgress(), config)).toBe(false);
    expect(finishedWork(merged(inProgress()), config)).toBe(true);
    expect(finishedWork(moves(inProgress(), [5, "Done"]), config)).toBe(false);
    expect(finishedWork(moves(story("BUG-1", null, { type: "bug" }), [5, "Done"]), config)).toBe(true);
    expect(finishedWork(moves(story("BUG-1", null, { type: "bug" }), [5, "Acceptance"]), config)).toBe(false);
    expect(finishedWork(moves(story("BUG-1", null, { type: "bug" }), [5, CANCELLED]), config)).toBe(false);
    expect(finishedWork(merged(feature("FEAT-1")), config)).toBe(false);
  });
});

describe("a bug's changes for the Inbox", () => {
  // Spec change (STORY-100): a Done bug's changes are an Inbox item; this case expected none, as a bug couldn't finish.
  it("wait on its card, which says so, until it is done; then they are an Inbox item and the card no longer says so", () => {
    expect(waitsForInbox(withHandIn(bug(), inInbox([TERM])), config)).toBe(true);
    const done = moves(withHandIn(bug(), inInbox([TERM])), [5, "Done"]);
    expect(waitsForInbox(done, config)).toBe(false);
    expect(knowledgeItemOf("/p", done, config)).toEqual({
      project: "/p",
      card: "BUG-1",
      title: "BUG-1",
      since: at(5),
      changes: reviewItems(handInOf(done)!.pending),
    });
    expect(waitsForInbox(withHandIn(bug(), inInbox([])), config)).toBe(false);
    expect(waitsForInbox(withHandIn(bug(), nextHandIn(null, "pending", records([TERM]))), config)).toBe(false);
    expect(waitsForInbox(withHandIn(inProgress(), inInbox([TERM])), config)).toBe(false);
  });
});

describe("the Inbox item of a card", () => {
  it("lists its waiting changes once the work is finished, with why one didn't fit", () => {
    const stored = inInbox([TERM, NOTE]);
    const problem = { ...stored, pending: [stored.pending[0]!, { ...stored.pending[1]!, problem: "No." }] };
    const card = merged(withHandIn(inProgress(), problem));
    expect(knowledgeItemOf("/p", card, config)).toEqual({
      project: "/p",
      card: "STORY-1",
      title: "STORY-1",
      since: at(9),
      changes: reviewItems(problem.pending),
    });
    expect(knowledgeItemOf("/p", card, config)?.changes[1]?.problem).toBe("No.");
  });

  it("is none while the work runs, or with nothing waiting", () => {
    expect(knowledgeItemOf("/p", withHandIn(inProgress(), inInbox([TERM])), config)).toBeNull();
    expect(knowledgeItemOf("/p", merged(withHandIn(inProgress(), inInbox([]))), config)).toBeNull();
    expect(knowledgeItemOf("/p", merged(inProgress()), config)).toBeNull();
  });

  it("comes through the Inbox's shape; an item with no changes is dropped", () => {
    const item = knowledgeItemOf("/p", merged(withHandIn(inProgress(), inInbox([TERM]))), config);
    expect(normalizeInbox({ items: [], knowledge: [item] })).toEqual({ ...EMPTY_INBOX, knowledge: [item] });
    expect(normalizeInbox({ items: [], knowledge: [{ ...item, changes: [] }] }).knowledge ?? []).toEqual([]);
  });
});

describe("Approve", () => {
  it("writes the kept changes as reworded, and drops the unticked ones", () => {
    const stored = inInbox([TERM, NOTE]);
    const review = [
      { id: changeId(TERM), keep: true, fields: { definition: "Reworded." } },
      { id: changeId(NOTE), keep: false },
    ];
    const done = approveHandIn(stored, review, FILES, ctx());
    if (!done.ok) throw new Error(done.error);
    expect(done.value.texts["CONTEXT.md"]).toContain("- **Hand-in** — Reworded.");
    expect(done.value.texts["NOTES.md"]).toBeUndefined();
    expect(done.value).toMatchObject({ written: 1, unfit: 0 });
    expect(done.value.stored.pending).toEqual([]);
    expect(done.value.stored.written.map((w) => w.change)).toEqual([{ ...TERM, definition: "Reworded." }]);
  });

  it("writes each change that fits; one that no longer fits waits on, with why, and the item with it", () => {
    const stored = inInbox([TERM, GONE, NOTE]);
    const done = approveHandIn(stored, keepAll([TERM, GONE, NOTE]), FILES, ctx());
    if (!done.ok) throw new Error(done.error);
    const alone = planHandIn(FILES, [GONE], ctx());
    expect(alone.ok).toBe(false);
    expect(done.value).toMatchObject({ written: 2, unfit: 1 });
    expect(done.value.texts["CONTEXT.md"]).toContain("**Hand-in**");
    expect(done.value.texts["NOTES.md"]).toContain("**Unit suites**");
    expect(done.value.stored.inbox).toBe(true);
    expect(done.value.stored.pending).toEqual([
      { id: changeId(GONE), change: GONE, markers: [], problem: alone.ok ? "" : unnumbered(alone.errors[0] ?? "") },
    ]);
    const card = merged(withHandIn(inProgress(), done.value.stored));
    expect(knowledgeItemOf("/p", card, config)?.changes.map((c) => c.change)).toEqual([GONE]);
  });

  it("keeps a change reworded onto a name its file already has, saying so, as Accept refuses it", () => {
    const stored = inInbox([TERM, NOTE]);
    const review = [
      { id: changeId(TERM), keep: true, fields: { term: "Card" } },
      { id: changeId(NOTE), keep: true },
    ];
    const done = approveHandIn(stored, review, FILES, ctx());
    if (!done.ok) throw new Error(done.error);
    const card = { ...TERM, term: "Card" };
    expect(done.value).toMatchObject({ written: 1, unfit: 1 });
    expect(done.value.stored.pending).toEqual([
      { id: changeId(card), change: card, markers: [], problem: KNOWLEDGE_INBOX_MESSAGES.taken("Card", "CONTEXT.md") },
    ]);
  });

  it("is refused whole for a stale review or a rewording the rules refuse, as at Accept", () => {
    const stored = inInbox([TERM, NOTE]);
    expect(approveHandIn(stored, keepAll([TERM]), FILES, ctx())).toEqual({
      ok: false,
      error: KNOWLEDGE_REVIEW_MESSAGES.stale,
    });
    const blank = [
      { id: changeId(TERM), keep: true, fields: { definition: " " } },
      { id: changeId(NOTE), keep: true },
    ];
    expect(approveHandIn(stored, blank, FILES, ctx()).ok).toBe(false);
    expect(approveHandIn(stored, undefined, FILES, ctx())).toEqual({
      ok: false,
      error: KNOWLEDGE_REVIEW_MESSAGES.needed,
    });
  });
});

describe("what Approve says it did", () => {
  it("counts the changes written and those still waiting, singular or plural", () => {
    expect(KNOWLEDGE_INBOX_COPY.approved(1, 0)).toBe("1 change written.");
    expect(KNOWLEDGE_INBOX_COPY.approved(2, 0)).toBe("2 changes written.");
    expect(KNOWLEDGE_INBOX_COPY.approved(1, 1)).toBe("1 change written. 1 didn't fit and is still waiting.");
    expect(KNOWLEDGE_INBOX_COPY.approved(0, 2)).toBe("0 changes written. 2 didn't fit and are still waiting.");
  });
});

describe("a plan's problems", () => {
  it("are each change's, unnumbered; one naming no change is the whole plan's, marking none unfit", () => {
    const one = "Change 2: there is no entry in NOTES.md.";
    expect(problemsByChange([one], 2)).toEqual(new Map([[1, [unnumbered(one)]]]));
    expect(problemsByChange([one, "The files can't be read."], 2)).toEqual({ error: "The files can't be read." });
    expect(problemsByChange(["Change 3: there is no entry in NOTES.md."], 2)).toEqual({
      error: "Change 3: there is no entry in NOTES.md.",
    });
  });

  it("still say why when a plan refused but gave no reason", () => {
    expect(problemsByChange([], 2)).toEqual({ error: KNOWLEDGE_INBOX_MESSAGES.unplanned });
    expect(KNOWLEDGE_INBOX_MESSAGES.unplanned).not.toBe("");
  });
});

describe("Dismiss", () => {
  it("drops every waiting change and keeps what was written", () => {
    const stored = {
      ...inInbox([TERM]),
      written: records([NOTE]).map(({ id, change, markers }) => ({ id, change, markers })),
    };
    expect(dismissedHandIn(stored)).toEqual({ written: stored.written, pending: [], applied: stored.applied });
  });
});
