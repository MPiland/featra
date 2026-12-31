/**
 * BUG-146: what a bug whose feature's branch no checkout has says and allows while it waits for its move on, on the real
 * rules; only the cards are built here. The saves are the server's tests (bug-moves.test.ts).
 */
import { describe, expect, it } from "vitest";
import {
  buildCardView,
  MAIN,
  MERGE_COPY,
  movesOnBranch,
  nextMove,
  normalizeCardView,
  recordAcceptance,
  recordEvidence,
  setStatus,
  type Card,
  type OwnedCard,
  type ProjectConfig,
} from "../src/index.ts";
import { at, config, story } from "./fixtures.ts";

const bug = (stage: string): Card => setStatus({ ...story("BUG-1", "FEAT-1"), type: "bug" }, stage, "dev-lead", at(5));
const verified = (card: Card) => recordEvidence(card, "verified", "system", at(6));
const accepted = (card: Card) => recordAcceptance(card, true, "user", at(7));
const free: ProjectConfig = { ...config, requireAccept: false };
const onBranch = (card: Card): OwnedCard => {
  const owner = { kind: "feature", branch: "feature/1-x" } as const;
  return { card, owner, shownFrom: owner, path: "b.md" };
};
const viewOf = (owned: OwnedCard, checkedOut: boolean, of = config) =>
  normalizeCardView(JSON.parse(JSON.stringify(buildCardView(owned, checkedOut, { config: of, cards: [owned.card] }))))!;
const says = (card: Card, of = config) => {
  const view = viewOf(onBranch(card), false, of);
  return MERGE_COPY.nextStep(view.mergedNext!, view.evidence.accepted);
};

describe("a bug whose feature's branch no checkout has", () => {
  it("is moved from In Review to Acceptance, and nowhere else", () => {
    const view = viewOf(onBranch(bug("In Review")), false);
    expect(view).toMatchObject({ moveOnBranch: true, mergedNext: { do: "move", stage: "Acceptance" } });
    expect(view.statusOptions.map((o) => o.value)).toEqual(["In Review", "Acceptance"]);
    expect(view.readOnly).not.toBeNull();
    expect(says(bug("In Review"))).toBe("Move it to Acceptance, then accept it.");
  });

  it("isn't told to accept it when it is already, or when the project needs no Accept", () => {
    expect(says(accepted(bug("In Review")))).toBe("Move it to Acceptance.");
    expect(says(bug("In Review"), free)).toBe("Move it to Acceptance.");
  });

  it("is moved to Done once it has all that needs, which with acceptance off is Verified alone", () => {
    expect(nextMove(verified(bug("Acceptance")), config)).toBeNull();
    expect(nextMove(accepted(bug("Acceptance")), config)).toBeNull();
    expect(nextMove(accepted(verified(bug("Acceptance"))), config)).toMatchObject({ do: "move", stage: "Done" });
    expect(nextMove(verified(bug("Acceptance")), free)).toMatchObject({ do: "move", stage: "Done" });
  });

  it("isn't moved from a stage before its review, which is the Dev Lead's", () => {
    for (const stage of ["New", "In Progress", "Done", "Cancelled"]) {
      expect(movesOnBranch(onBranch(bug(stage)), config)).toBe(false);
      expect(viewOf(onBranch(bug(stage)), false).mergedNext).toBeUndefined();
    }
  });
});

it("a bug where its branch is checked out is moved as any card there, with nothing more said", () => {
  const view = viewOf({ card: bug("In Review"), owner: MAIN, shownFrom: MAIN, path: "b.md" }, true);
  expect(view.mergedNext).toBeUndefined();
  expect(view.moveOnBranch).toBeUndefined();
  expect(view.statusOptions.map((o) => o.value)).toEqual(expect.arrayContaining(["In Progress", "Acceptance"]));
});
