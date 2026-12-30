/** Two copies of one card, joined (BUG-136): what one side changed stays, what both changed clashes. */
import { describe, expect, it } from "vitest";
import {
  clashText,
  commonCard,
  evidenceState,
  KNOWLEDGE_KEY,
  mergeCards,
  recordAcceptance,
  setStatus,
  type Card,
} from "../src/index.ts";
import { at, story } from "./fixtures.ts";

const base: Card = {
  ...story("STORY-1", "FEAT-1", { status: "In Review" }),
  description: "It opens.",
  acs: [
    { text: "Opens", done: false, test: null },
    { text: "Closes", done: false, test: null },
  ],
  notes: "",
};
const joined = (here: Card, there: Card, from: Card | null = base): Card => {
  const merge = mergeCards(from, here, there);
  if (!merge.ok) throw new Error(JSON.stringify(merge.clashes));
  return merge.card;
};
const clashes = (here: Card, there: Card, from: Card | null = base) => {
  const merge = mergeCards(from, here, there);
  return merge.ok ? [] : merge.clashes;
};

describe("mergeCards", () => {
  it("keeps what only one copy changed, whichever it is", () => {
    const here = { ...base, title: "Mine" };
    const there = { ...base, notes: "Theirs", pr: "https://github.com/a/b/pull/1" };
    expect(joined(here, there)).toEqual({ ...base, title: "Mine", notes: "Theirs", pr: there.pr });
    expect(joined(there, here)).toEqual({ ...base, title: "Mine", notes: "Theirs", pr: there.pr });
  });

  it("keeps a removal by one copy", () => {
    const from = { ...base, notes: "Old", extra: { due: "today" } };
    expect(joined({ ...from, extra: {} }, { ...from, notes: "" }, from)).toMatchObject({ notes: "", extra: {} });
  });

  it("joins the criteria item by item, and takes an added one", () => {
    const here = { ...base, acs: [{ ...base.acs[0]!, done: true, test: "a.test.ts" }, base.acs[1]!] };
    const there = { ...base, acs: [{ ...base.acs[0]!, text: "Opens at once" }, base.acs[1]!] };
    expect(joined(here, there).acs[0]).toEqual({ text: "Opens at once", done: true, test: "a.test.ts" });
    const more = { ...base, acs: [...base.acs, { text: "Stays", done: false, test: null }] };
    expect(joined(base, more).acs).toHaveLength(3);
    expect(clashes(here, more)).toEqual([{ what: "acceptance criteria", there: null }]);
  });

  it("keeps every event of both by when it happened, and one they share once", () => {
    const accepted = recordAcceptance(base, true, "user", at(20));
    const here = setStatus(accepted, "Acceptance", "user", at(22));
    const there = setStatus(recordAcceptance(base, true, "user", at(20)), "In Review", "user", at(21));
    const other = { at: at(21), field: "content" as const, from: null, to: "title", by: "user" };
    const { history } = joined(here, { ...there, history: [...accepted.history, other] });
    expect(history.slice(0, base.history.length)).toEqual(base.history);
    expect(history.slice(base.history.length).map((e) => e.at)).toEqual([at(20), at(21), at(22)]);
    expect(evidenceState(joined(here, base)).accepted).toBe(true);
  });

  it("names what both changed to something else, with the feature's short values", () => {
    const here = { ...base, title: "Mine", description: "A", extra: { [KNOWLEDGE_KEY]: 1 } };
    const there = { ...base, title: "Theirs", description: "B", extra: { [KNOWLEDGE_KEY]: 2 } };
    expect(clashes(here, there)).toEqual(
      expect.arrayContaining([
        { what: "title", there: "Theirs" },
        { what: "description", there: null },
        { what: "knowledge changes", there: null },
      ]),
    );
    expect(clashes(here, here)).toEqual([]);
  });

  it("takes the stage of the copy that has every move of the other, else it clashes", () => {
    const here = setStatus(base, "Acceptance", "user", at(20));
    const there = setStatus(here, "Done", "user", at(21));
    expect(joined(here, there).status).toBe("Done");
    expect(joined(there, here).status).toBe("Done");
    const back = setStatus(base, "In Progress", "user", at(20));
    expect(clashes(here, back)).toEqual([{ what: "stage", there: "In Progress" }]);
  });

  it("takes any difference for a clash when the copies have no card in common", () => {
    expect(clashes({ ...base, title: "Mine" }, base, null)).toEqual([{ what: "title", there: base.title }]);
    expect(joined(base, base, null)).toEqual(base);
  });
});

describe("commonCard", () => {
  const settled = setStatus(base, "Acceptance", "user", at(20));
  it("is the first version whose whole history the folder's card goes on from", () => {
    const edited = { ...settled, title: "Edited in the file" };
    const later = setStatus(settled, "Done", "user", at(25));
    const here = recordAcceptance(settled, true, "user", at(24));
    expect(commonCard(here, [base, settled, edited, later])).toBe(settled);
  });
  it("is the version the folder's card still is, and none when there is none", () => {
    expect(commonCard(settled, [base, settled, { ...settled, title: "x" }])).toBe(settled);
    const other = { ...base, history: [{ at: at(1), field: "status" as const, from: null, to: "X", by: "user" }] };
    expect(commonCard(base, [other])).toBeNull();
  });
});

describe("clashText", () => {
  it("names one with its value, or all of them", () => {
    expect(clashText("STORY-1", "feature/x", [{ what: "title", there: "B" }])).toBe(
      `STORY-1's title was changed both on this card and in feature/x, where it is "B".`,
    );
    const two = [
      { what: "title", there: "B" },
      { what: "notes", there: null },
    ];
    expect(clashText("STORY-1", "feature/x", two)).toBe(
      "STORY-1's title and notes were changed both on this card and in feature/x.",
    );
    expect(clashText("STORY-1", "feature/x", [{ what: "notes", there: null }])).toBe(
      "STORY-1's notes were changed both on this card and in feature/x.",
    );
    expect(clashText("STORY-1", "feature/x", [{ what: "description", there: null }])).toContain(
      "description was changed",
    );
  });
});
