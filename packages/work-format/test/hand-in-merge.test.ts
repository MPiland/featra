/** The two copies' hand-ins as one, and which stage the joined card is in (BUG-149). */
import { describe, expect, it } from "vitest";
import {
  changeId,
  handInOf,
  joinHandIns,
  mergeCards,
  nextHandIn,
  notBefore,
  reviewedHandIn,
  reviewLeft,
  reviewStands,
  withHandIn,
  type Card,
  type HistoryEvent,
  type KnowledgeChange,
  type StoredChange,
  type StoredHandIn,
} from "../src/index.ts";
import { config, story } from "./fixtures.ts";

const change = (topic: string, note = `About ${topic}.`): KnowledgeChange => ({ kind: "note", topic, note });
const stored = (topic: string, note?: string): StoredChange => {
  const one = change(topic, note);
  return { id: changeId(one), change: one, markers: [] };
};
const [A, B, C] = [stored("A"), stored("B"), stored("C")];
const written = (...list: StoredChange[]) => list.map(({ id, change: said }) => ({ id, change: said, markers: ["m"] }));
const card = (hand: StoredHandIn) => withHandIn(story("STORY-1", "FEAT-1"), hand);
const at = (status: string) => story("STORY-1", "FEAT-1", { status });
const keep = (c: StoredChange, kept = true) => ({ id: c.id, keep: kept });
const handIn = (more: Partial<StoredHandIn> = {}): StoredHandIn => ({ written: [], pending: [], applied: [], ...more });
const base = handIn({ pending: [A], from: "First" });

describe("joinHandIns", () => {
  it("keeps what the feature wrote, and lets what was handed in since wait", () => {
    const here = handIn({ pending: [A, B], applied: ["x"], from: "Second" });
    const there = handIn({ written: written(A), applied: ["y"] });
    expect(joinHandIns(base, here, there)).toEqual({
      written: written(A),
      pending: [B],
      applied: ["y", "x"],
      from: "Second",
    });
  });

  it("lets what each side handed in wait, but not what one side replaced", () => {
    const joined = joinHandIns(base, handIn({ pending: [B] }), handIn({ pending: [A, C] }));
    expect(joined?.pending).toEqual([C, B]);
  });

  it("drops a change handed in since that a review in the other copy was about", () => {
    const here = handIn({ pending: [B, C] });
    const there = handIn({ written: written(stored("Renamed")), reviewed: [A.id, B.id] });
    expect(joinHandIns(base, here, there)).toEqual({ ...there, pending: [C] });
  });

  it("lets a change wait again that was handed in once more after its review", () => {
    const over = handIn({ reviewed: [A.id] });
    const again = nextHandIn(over, "pending", [{ id: A.id, change: A.change, markers: [], removed: [] }]);
    // The base may be from before that review, which adds no history.
    for (const from of [over, handIn(), handIn({ pending: [B] })])
      expect(joinHandIns(from, again, over)?.pending).toEqual([A]);
    const twice = handIn({ reviewed: [A.id, A.id] });
    expect(joinHandIns(over, again, twice)?.pending).toEqual([]);
  });

  it("names nobody for changes that no longer wait", () => {
    expect(joinHandIns(base, base, handIn({ written: written(A) }))).toEqual(handIn({ written: written(A) }));
  });

  it("can't join what both wrote, or changes waiting for another review", () => {
    expect(joinHandIns(base, handIn({ written: written(A) }), handIn({ written: written(B) }))).toBeNull();
    const inbox = handIn({ pending: [B], inbox: true });
    expect(joinHandIns(undefined, inbox, handIn({ pending: [C] }))).toBeNull();
  });
});

describe("reviewedHandIn", () => {
  it("keeps what this review and those before it were about, on the card too", () => {
    const before = handIn({ pending: [A, B], reviewed: [C.id, A.id] });
    const after = reviewedHandIn(before, handIn({ written: written(A) }));
    expect(after).toEqual(handIn({ written: written(A), reviewed: [C.id, A.id, A.id, B.id] }));
    expect(handInOf(card(after))).toEqual(after);
    expect(card(handIn()).extra.knowledge).not.toHaveProperty("reviewed");
  });
});

describe("mergeCards with knowledge changed in both copies", () => {
  const there = card(handIn({ written: written(A) }));

  it("joins it from the card both had", () => {
    const merge = mergeCards(card(base), card(handIn({ pending: [B] })), there);
    expect(merge).toMatchObject({ ok: true, card: card(handIn({ written: written(A), pending: [B] })) });
  });

  it("is a clash without one, or when a copy can't be read", () => {
    const clash = { ok: false, clashes: [{ what: "knowledge changes", there: null }] };
    expect(mergeCards(null, card(handIn({ pending: [B] })), there)).toEqual(clash);
    const odd = { ...there, extra: { knowledge: "odd" } };
    expect(mergeCards(card(base), odd, there)).toEqual(clash);
  });
});

const move = (from: string, to: string, n: number): HistoryEvent => ({
  at: `2026-12-30T10:00:0${n}Z`,
  field: "status",
  from,
  to,
  by: "user",
});
const moved = (status: string, ...history: HistoryEvent[]): Card => ({ ...at(status), history });

describe("mergeCards of a story cancelled in its feature", () => {
  const both = moved("In Review", move("New", "In Review", 1));
  const away = moved("Cancelled", ...both.history, move("In Review", "Cancelled", 2));
  const status = (here: Card, there: Card) => mergeCards(both, here, there);

  it("takes the stage the user moved it back to from there", () => {
    const here = moved(
      "In Review",
      ...both.history,
      move("In Review", "Cancelled", 3),
      move("Cancelled", "In Review", 4),
    );
    expect(status(here, away)).toMatchObject({ ok: true, card: { status: "In Review" } });
    expect(status(here, { ...away, history: both.history })).toMatchObject({ ok: true, card: { status: "In Review" } });
  });

  it("takes the feature's when it was cancelled there later, or not moved back here", () => {
    const here = moved(
      "In Review",
      ...both.history,
      move("In Review", "Cancelled", 3),
      move("Cancelled", "In Review", 4),
    );
    const later = moved("Cancelled", ...both.history, move("In Review", "Cancelled", 5));
    expect(status(here, later)).toMatchObject({ ok: true, card: { status: "Cancelled" } });
    expect(status(both, away)).toMatchObject({ ok: true, card: { status: "Cancelled" } });
  });
});

describe("notBefore", () => {
  it.each([
    ["New", "In Review", "In Review"],
    ["Done", "Acceptance", "Done"],
    ["Acceptance", "Acceptance", "Acceptance"],
    ["Cancelled", "Cancelled", "Cancelled"],
  ])("for %s joined and %s in the folder is %s", (joined, here, status) => {
    expect(notBefore(at(joined), at(here), config)).toEqual({ ...at(joined), status });
  });

  it("is nothing for a stage the project doesn't have", () => {
    expect(notBefore(at("Cancelled"), at("In Review"), config)).toBeNull();
  });
});

describe("a review of changes an earlier one was saved for", () => {
  it("is left with what still waits", () => {
    expect(reviewLeft([keep(A), keep(B)], [A, B], [B])).toEqual([keep(B)]);
    expect(reviewLeft(undefined, [A], [])).toBeUndefined();
    expect(reviewLeft([keep(C)], [A], [])).toEqual([keep(C)]);
  });

  it("stands when what no longer waits is as it says", () => {
    const there = handIn({ written: written(A), pending: [C] });
    expect(reviewStands([keep(A), keep(B, false), keep(C)], [A, B, C], there)).toBe(true);
    expect(reviewStands([keep(A, false)], [A], there)).toBe(false);
    expect(reviewStands([keep(B)], [B], there)).toBe(false);
    expect(reviewStands("odd", [A], there)).toBe(false);
  });

  it("stands for a change reworded, written or waiting with why", () => {
    const reworded = stored("A", "Said better.");
    const review = [{ ...keep(A), fields: { note: "Said better." } }];
    expect(reviewStands(review, [A], handIn({ written: written(reworded) }))).toBe(true);
    expect(reviewStands(review, [A], handIn({ pending: [{ ...reworded, problem: "Too long." }] }))).toBe(true);
    expect(reviewStands(review, [A], handIn({ written: written(A) }))).toBe(false);
  });
});
