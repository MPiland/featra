/**
 * STORY-98: reviewing a hand-in's waiting knowledge changes when the story or bug is accepted. The rules over the
 * changes and the card, run for real; only the card data is built here (fixtures.ts calls work-format's constructors).
 */
import { describe, expect, it } from "vitest";
import {
  acceptedWithKnowledge,
  acceptReview,
  buildCardView,
  buildWorkList,
  changeId,
  evidenceState,
  handInOf,
  KNOWLEDGE_REVIEW_MESSAGES,
  MAIN,
  namedProblems,
  nextHandIn,
  normalizeCardView,
  normalizeReviewItems,
  normalizeWorkList,
  recordEvidence,
  reviewedChanges,
  reviewFields,
  reviewGroups,
  renamedOnto,
  rewordChange,
  sentBackStory,
  unnumbered,
  verifiedBehind,
  withCheckEvidence,
  withHandIn,
  type Card,
  type ChangeRecord,
  type KnowledgeChange,
  type StoredHandIn,
} from "../src/index.ts";
import { at, config, moves, story } from "./fixtures.ts";

const TERM: KnowledgeChange = { kind: "term", term: "Hand-in", definition: "What a session learned." };
const NOTE: KnowledgeChange = { kind: "note", topic: "Unit suites", note: "Run them one at a time." };
const DECISION: KnowledgeChange = { kind: "decision", decision: "Use a socket", why: "It is live.", rejected: [] };
const records = (changes: KnowledgeChange[]): ChangeRecord[] =>
  changes.map((change) => ({ id: changeId(change), change, markers: [], removed: [] }));
/** The hand-in of `changes`, waiting for review, by `from`. */
const waitingOn = (changes: KnowledgeChange[], from = "Developer (STORY-1)"): StoredHandIn =>
  nextHandIn(null, "pending", records(changes), from);
const pending = (changes: KnowledgeChange[]) => waitingOn(changes).pending;
const ids = (changes: KnowledgeChange[]) => changes.map(changeId);
const inAcceptance = (): Card =>
  moves(story("STORY-1", "FEAT-1"), [1, "In Progress"], [2, "In Review"], [3, "Acceptance"]);

describe("the fields a change can be reworded in", () => {
  it("are its wording, never the entry, file or decision it names", () => {
    expect(reviewFields(TERM).map((f) => f.name)).toEqual(["term", "definition"]);
    expect(reviewFields({ ...TERM, fix: true }).map((f) => f.name)).toEqual(["definition"]);
    expect(reviewFields({ ...NOTE, fix: true }).map((f) => f.name)).toEqual(["note"]);
    expect(reviewFields({ ...DECISION, supersedes: "Use polling" }).map((f) => f.name)).toEqual(["decision", "why"]);
    expect(reviewFields({ kind: "answer", question: "Who?", answer: "The user", why: "y" }).map((f) => f.name)).toEqual(
      ["answer", "why"],
    );
    expect(reviewFields({ kind: "remove", file: "NOTES.md", entry: "Old" })).toEqual([]);
    const adr = reviewFields({ kind: "adr", title: "T", context: "c", decision: "d", consequences: "q" });
    expect(adr.map((f) => [f.name, f.long])).toEqual([
      ["title", false],
      ["context", true],
      ["decision", true],
      ["consequences", true],
    ]);
  });
});

describe("rewording a change", () => {
  it("is read by the same rules as a session's input", () => {
    expect(rewordChange(TERM, { definition: "  What a session\nlearned, kept.  " })).toEqual({
      ok: true,
      value: { ...TERM, definition: "What a session learned, kept." },
    });
    const marked = rewordChange(NOTE, { note: "Run <!-- featra:abc12345 --> one at a time." });
    expect(marked).toEqual({ ok: true, value: { ...NOTE, note: "Run one at a time." } });
    expect(rewordChange(TERM, { definition: " " })).toEqual({
      ok: false,
      error: 'Change 1: "definition" is required: give it as text.',
    });
  });

  it("refuses a field the change can't be reworded in: no other file, entry or path gets in", () => {
    const remove: KnowledgeChange = { kind: "remove", file: "NOTES.md", entry: "Old" };
    expect(rewordChange(remove, { file: "CLAUDE.md" })).toEqual({
      ok: false,
      error: KNOWLEDGE_REVIEW_MESSAGES.field("Old", "file"),
    });
    expect(rewordChange({ ...TERM, fix: true }, { term: "Other" })).toEqual({
      ok: false,
      error: KNOWLEDGE_REVIEW_MESSAGES.field("Hand-in", "term"),
    });
    expect(rewordChange(DECISION, { supersedes: "Anything" })).toEqual({
      ok: false,
      error: KNOWLEDGE_REVIEW_MESSAGES.field("Use a socket", "supersedes"),
    });
    expect(rewordChange(TERM, { kind: "note" }).ok).toBe(false);
  });

  it("shows a problem in one change's form without its place in a list (review nit)", () => {
    const error = rewordChange(TERM, { definition: " " });
    expect(error.ok ? null : unnumbered(error.error)).toBe('"definition" is required: give it as text.');
    expect(unnumbered("Other.")).toBe("Other.");
  });

  it("names a change in a problem by what it is called, not its place in the list", () => {
    expect(namedProblems(["Change 2: no longer fits.", "Other."], [TERM, NOTE])).toEqual([
      '"Unit suites": no longer fits.',
      "Other.",
    ]);
  });
});

describe("the changes an accept writes", () => {
  const list = [TERM, NOTE, DECISION];

  it("need a review while any wait: an Accept from a Work row or a chat writes none unseen (review fix 6)", () => {
    const needed = { ok: false, error: KNOWLEDGE_REVIEW_MESSAGES.needed };
    expect(reviewedChanges(pending(list), undefined)).toEqual(needed);
    expect(reviewedChanges(pending(list), null)).toEqual(needed);
    expect(reviewedChanges([], undefined)).toEqual({ ok: true, value: [] });
  });

  it("are the ticked ones, in their order, each as reworded; unticked ones are dropped", () => {
    const review = [
      { id: changeId(DECISION), keep: true },
      { id: changeId(NOTE), keep: false },
      { id: changeId(TERM), keep: true, fields: { definition: "What a session learned and kept." } },
    ];
    expect(reviewedChanges(pending(list), review)).toEqual({
      ok: true,
      value: [{ ...TERM, definition: "What a session learned and kept." }, DECISION],
    });
    expect(
      reviewedChanges(
        pending(list),
        list.map((c) => ({ id: changeId(c), keep: false })),
      ),
    ).toEqual({
      ok: true,
      value: [],
    });
  });

  it("refuses a review that doesn't list each waiting change once: one handed in since is never written unseen", () => {
    const [term, note, decision] = ids(list) as [string, string, string];
    const stale = { ok: false, error: KNOWLEDGE_REVIEW_MESSAGES.stale };
    expect(
      reviewedChanges(
        pending(list),
        [term, note].map((id) => ({ id, keep: true })),
      ),
    ).toEqual(stale);
    expect(
      reviewedChanges(
        pending(list),
        [term, note, note].map((id) => ({ id, keep: true })),
      ),
    ).toEqual(stale);
    expect(
      reviewedChanges(
        pending(list),
        [term, note, "other"].map((id) => ({ id, keep: true })),
      ),
    ).toEqual(stale);
    const four = [term, note, decision, "other"].map((id) => ({ id, keep: true }));
    expect(reviewedChanges(pending(list), four)).toEqual(stale);
  });

  it("refuses a review that isn't one", () => {
    const shape = { ok: false, error: KNOWLEDGE_REVIEW_MESSAGES.shape };
    expect(reviewedChanges(pending(list), "all")).toEqual(shape);
    expect(reviewedChanges(pending(list), [{ id: changeId(TERM) }])).toEqual(shape);
    expect(reviewedChanges(pending(list), [{ id: changeId(TERM), keep: true, fields: { definition: 3 } }])).toEqual(
      shape,
    );
  });

  it("finds the terms and notes a rewording renamed onto a name already in their file (review nit)", () => {
    const renamed = { ...TERM, term: "Owner copy" };
    const fixed = { ...NOTE, fix: true as const, topic: "Elsewhere" };
    // Left out as already there: the renamed term is caught; one handed in under its name, or a fix, is not.
    expect(renamedOnto(pending(list), [renamed, TERM, fixed, DECISION])).toEqual([renamed]);
    expect(renamedOnto(pending(list), [{ ...NOTE, topic: "UNIT SUITES" }])).toEqual([]);
  });

  it("refuses a rewording the rules refuse, naming the change", () => {
    const review = list.map((c) => ({ id: changeId(c), keep: true, ...(c === NOTE ? { fields: { note: "" } } : {}) }));
    expect(reviewedChanges(pending(list), review)).toEqual({
      ok: false,
      error: KNOWLEDGE_REVIEW_MESSAGES.wording('"Unit suites": "note" is required: give it as text.'),
    });
  });
});

describe("the hand-in waiting for review", () => {
  it("keeps who handed it in, and the next hand-in replaces it", () => {
    const first = waitingOn([TERM, NOTE]);
    expect(first.from).toBe("Developer (STORY-1)");
    const next = nextHandIn(first, "pending", records([DECISION]), "Developer (STORY-1) again");
    expect(next.pending.map((p) => p.change)).toEqual([DECISION]);
    expect(next.from).toBe("Developer (STORY-1) again");
    const card = withHandIn(inAcceptance(), next);
    expect(handInOf(card)).toEqual(next);
  });

  it("stays on the card when the story is sent back", () => {
    const card = withHandIn(inAcceptance(), waitingOn([TERM, NOTE]));
    const back = sentBackStory(card, config, "Not yet.", false, "user", at(5));
    expect(handInOf(back)).toEqual(handInOf(card));
  });

  it("is written, and no longer waits, once accepted; its writer is dropped with it", () => {
    const written = nextHandIn(waitingOn([TERM, NOTE]), "written", records([TERM]));
    expect(written.pending).toEqual([]);
    expect(written.written.map((w) => w.change)).toEqual([TERM]);
    expect(handInOf(withHandIn(inAcceptance(), written))?.from).toBeUndefined();
  });
});

describe("the Accept view's list", () => {
  it("is the waiting changes, by file, only while the story waits for acceptance; it survives the socket", () => {
    const card = withHandIn(inAcceptance(), waitingOn([NOTE, TERM]));
    expect(acceptReview(card)?.map((i) => i.id)).toEqual(ids([NOTE, TERM]));
    expect(reviewGroups(acceptReview(card) ?? []).map((g) => [g.file, g.items.map((i) => i.id)])).toEqual([
      ["CONTEXT.md", [changeId(TERM)]],
      ["NOTES.md", [changeId(NOTE)]],
    ]);
    const owned = { card, owner: MAIN, shownFrom: MAIN, path: "STORY-1.md" };
    const view = buildCardView(owned, true, { config, cards: [card] });
    expect(view.review?.map((i) => [i.id, i.fields.map((f) => f.name)])).toEqual([
      [changeId(NOTE), ["topic", "note"]],
      [changeId(TERM), ["term", "definition"]],
    ]);
    expect(normalizeCardView(JSON.parse(JSON.stringify(view)))?.review).toEqual(view.review);
    const building = withHandIn(moves(story("STORY-1", "FEAT-1"), [1, "In Progress"]), waitingOn([NOTE]));
    expect(buildCardView({ ...owned, card: building }, true, { config, cards: [building] }).review).toBeUndefined();
    expect(acceptReview(withHandIn(inAcceptance(), waitingOn([])))).toBeNull();
  });
});

const verified = (card: Card) => recordEvidence(card, "verified", "system", at(4));

describe("accepting with knowledge", () => {
  it("records the accept with the hand-in as written, and Done when Verified", () => {
    const card = verified(withHandIn(inAcceptance(), waitingOn([TERM])));
    const stored = nextHandIn(handInOf(card), "written", records([TERM]));
    const next = acceptedWithKnowledge(card, config, stored, false, at(5));
    expect(handInOf(next)).toEqual(stored);
    expect(evidenceState(next).accepted).toBe(true);
    expect(next.status).toBe("Done");
  });

  it("withdraws Verified when the knowledge commit moved the story's branch: it waits for checks on it", () => {
    const card = verified(withHandIn(inAcceptance(), waitingOn([TERM])));
    const next = acceptedWithKnowledge(card, config, nextHandIn(handInOf(card), "written", []), true, at(5));
    expect(evidenceState(next)).toMatchObject({ accepted: true, verified: false });
    expect(next.status).toBe("Acceptance");
    expect(next.history.find((e) => e.field === "evidence" && e.to === "unverified")?.by).toBe("system");
  });
});

const checkedAt = (head: string) =>
  withCheckEvidence(inAcceptance(), config, { passed: true, acs: [], head }, "system", at(4));

describe("Verified given for a commit the branch has left (review fix 3)", () => {
  it("is behind when checks ran locally at another commit than the branch's tip", () => {
    expect(verifiedBehind(checkedAt("aaa"), { tip: "bbb", pushed: null })).toBe(true);
    expect(verifiedBehind(checkedAt("aaa"), { tip: "aaa", pushed: "zzz" })).toBe(false);
  });

  it("is behind, when CI gave it (no commit named), while the branch has commits not pushed", () => {
    const ci = verified(inAcceptance());
    expect(verifiedBehind(ci, { tip: "bbb", pushed: "aaa" })).toBe(true);
    expect(verifiedBehind(ci, { tip: "aaa", pushed: "aaa" })).toBe(false);
    expect(verifiedBehind(ci, { tip: "aaa", pushed: null })).toBe(false);
  });

  it("is never behind when not Verified, or when the branch is gone", () => {
    expect(verifiedBehind(inAcceptance(), { tip: "bbb", pushed: "aaa" })).toBe(false);
    expect(verifiedBehind(checkedAt("aaa"), { tip: null, pushed: null })).toBe(false);
  });
});

const rowOf = (card: Card) => {
  const owned = { card, owner: MAIN, shownFrom: MAIN, path: `${card.id}.md` };
  const list = buildWorkList({ cards: [owned], stale: [], problems: [] }, config);
  return { list, rows: list.epics.flatMap((e) => e.features.flatMap((f) => f.stories)) };
};

describe("the Work row of a story whose knowledge changes wait (review fix 6)", () => {
  it("says so, so its Accept opens the card where they are reviewed; it survives the socket", () => {
    const waiting = withHandIn(inAcceptance(), waitingOn([TERM]));
    const { list, rows } = rowOf(waiting);
    expect(rows[0]).toMatchObject({ awaiting: true, review: true });
    expect(normalizeWorkList(JSON.parse(JSON.stringify(list)))).toEqual(list);
    expect(rowOf(inAcceptance()).rows[0]?.review).toBeUndefined();
    expect(rowOf(withHandIn(inAcceptance(), waitingOn([]))).rows[0]?.review).toBeUndefined();
  });
});

describe("the review as it crosses the socket", () => {
  it("keeps each item with a change's shape and its fields, and drops the rest", () => {
    const item = { id: changeId(DECISION), change: DECISION, fields: reviewFields(DECISION) };
    expect(normalizeReviewItems([item])).toEqual([item]);
    expect(
      normalizeReviewItems([
        { id: "a", change: { kind: "term", term: "Hand-in" }, fields: [] },
        { id: "b", change: { kind: "decision", decision: "D", why: "W", rejected: [1] }, fields: [] },
        { id: "c", change: { kind: "rumour", text: "T" }, fields: [] },
        { change: TERM, fields: [] },
        "d",
      ]),
    ).toEqual([]);
    expect(normalizeReviewItems([{ id: "e", change: NOTE, fields: [{ name: "note" }, "x"] }])).toEqual([
      { id: "e", change: NOTE, fields: [] },
    ]);
    expect(normalizeReviewItems(null)).toEqual([]);
  });
});
