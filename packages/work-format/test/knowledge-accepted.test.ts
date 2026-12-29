/**
 * STORY-98: what an Accept with knowledge leaves on the card, when its Verified is for a commit the branch has left,
 * and the Work row of a story whose changes wait. The rules run for real; only the card data is built here. Split from
 * knowledge-review.test.ts.
 */
import { describe, expect, it } from "vitest";
import {
  acceptedWithKnowledge,
  buildWorkList,
  evidenceState,
  handInOf,
  MAIN,
  nextHandIn,
  normalizeWorkList,
  recordEvidence,
  verifiedBehind,
  withCheckEvidence,
  withHandIn,
  type Card,
} from "../src/index.ts";
import { at, config } from "./fixtures.ts";
import { inAcceptance, records, TERM, waitingOn } from "./knowledge-review-fixtures.ts";
const verified = (card: Card) => recordEvidence(card, "verified", "system", at(4));

describe("accepting with knowledge", () => {
  it("records the accept with the hand-in as written, and Done when Verified", () => {
    const card = verified(withHandIn(inAcceptance(), waitingOn([TERM])));
    const stored = nextHandIn(handInOf(card), "written", records([TERM]));
    const next = acceptedWithKnowledge(card, config, stored, "no", at(5));
    expect(handInOf(next)).toEqual(stored);
    expect(evidenceState(next).accepted).toBe(true);
    expect(next.status).toBe("Done");
  });

  it("withdraws Verified when the knowledge commit moved the story's branch: it waits for checks on it", () => {
    const card = verified(withHandIn(inAcceptance(), waitingOn([TERM])));
    const next = acceptedWithKnowledge(card, config, nextHandIn(handInOf(card), "written", []), "moved", at(5));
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

  it("is behind when CI gave it and its PR's head isn't known: CI may not have seen the tip (BUG-128)", () => {
    const pr = "https://github.com/acme/app/pull/1";
    const ci = { ...verified(inAcceptance()), pr };
    expect(verifiedBehind(ci, { tip: "aaa", pushed: null })).toBe(true);
    // The commit it was for is on the card, so the PR's head isn't needed.
    const named = { ...checkedAt("aaa"), pr };
    expect(verifiedBehind(named, { tip: "aaa", pushed: null })).toBe(false);
    expect(verifiedBehind(named, { tip: "bbb", pushed: null })).toBe(true);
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
