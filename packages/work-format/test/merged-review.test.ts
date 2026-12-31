/**
 * BUG-136, criterion 6: what a story merged while In Review says and allows, on the real rules; only the cards are built
 * here. The saves are the server's tests (merged-in-review.test.ts).
 */
import { describe, expect, it } from "vitest";
import {
  ACCEPT_MESSAGES,
  appendHistory,
  applyCardEdit,
  buildCardView,
  DESIGN_REVIEW_COPY,
  evidenceFolder,
  MAIN,
  mergedNext,
  mergedStory,
  movesOnBranch,
  normalizeCardView,
  recordAcceptance,
  recordEvidence,
  reviewCleared,
  sendBackRefusal,
  setStatus,
  statusChoices,
  type Card,
  type OwnedCard,
  type ProjectConfig,
} from "../src/index.ts";
import { at, config, moves, story } from "./fixtures.ts";

const reviewed: ProjectConfig = { ...config, designReview: true };
const inReview = (): Card => moves(story("STORY-1", "FEAT-1"), [1, "In Progress"], [2, "In Review"]);
const merged = (card: Card) => mergedStory(card, "feature/1-x", "system", at(10));
const withShot = (card: Card): Card => ({
  ...card,
  acs: [{ text: "Opens", done: false, test: null, evidence: `${evidenceFolder(card)}ac1-page.png` }],
});
const ctx = (card: Card, of = reviewed) => ({ config: of, cards: [card] });
const values = (card: Card, of = reviewed) => statusChoices(card, ctx(card, of)).map((o) => o.value);
const onBranch = (card: Card): OwnedCard => {
  const owner = { kind: "feature", branch: "feature/1-x" } as const;
  return { card, owner, shownFrom: owner, path: "c.md" };
};
const here = (card: Card): OwnedCard => ({ card, owner: MAIN, shownFrom: MAIN, path: "c.md" });
const toAcceptance = (card: Card, of = reviewed) =>
  applyCardEdit(card, { field: "status", from: card.status, to: "Acceptance" }, ctx(card, of), "user", at(20));

const to = (card: Card, stage: string) =>
  applyCardEdit(card, { field: "status", from: card.status, to: stage }, ctx(card), "user", at(20));
const ready = (card: Card) =>
  recordAcceptance(recordEvidence(card, "verified", "system", at(11)), true, "user", at(12));

describe("mergedNext", () => {
  it("is the move, or first the clear while a design review is open", () => {
    expect(mergedNext(merged(inReview()), reviewed)).toEqual({ do: "move", stage: "Acceptance" });
    const waiting = merged(withShot(inReview()));
    expect(mergedNext(waiting, reviewed)).toEqual({ do: "clear", stage: "Acceptance" });
    const cleared = appendHistory(waiting, { at: at(12), field: "design-review", from: null, to: "cleared", by: "x" });
    expect(mergedNext(cleared, reviewed)).toEqual({ do: "move", stage: "Acceptance" });
    // With the project's design review off, screenshots hold nothing back.
    expect(mergedNext(waiting, { ...config, designReview: false })?.do).toBe("move");
  });

  it("is the move from before its review too, by way of In Review while a design review is open (BUG-148)", () => {
    for (const stage of ["New", "In Progress"]) {
      const back = (card: Card) => merged(setStatus(card, stage, "user", at(5)));
      expect(mergedNext(back(inReview()), reviewed)).toEqual({ do: "move", stage: "Acceptance" });
      expect(mergedNext(back(withShot(inReview())), reviewed)).toEqual({ do: "review", stage: "In Review" });
    }
  });

  it("is nothing for a story that isn't merged, or is past its review or Cancelled", () => {
    for (const stage of ["In Progress", "In Review"]) {
      expect(mergedNext(setStatus(inReview(), stage, "user", at(5)), reviewed)).toBeNull();
    }
    for (const stage of ["Acceptance", "Done", "Cancelled"]) {
      expect(mergedNext(merged(setStatus(inReview(), stage, "user", at(5))), reviewed)).toBeNull();
    }
  });
});

describe("the move to Acceptance", () => {
  it("isn't offered, and is refused, while a merged story's design review is open", () => {
    const waiting = merged(withShot(inReview()));
    expect(values(waiting)).not.toContain("Acceptance");
    expect(toAcceptance(waiting)).toEqual({
      ok: false,
      error: "Can't move to Acceptance: clear STORY-1's design review first.",
    });
    expect(toAcceptance(merged(inReview()))).toMatchObject({ ok: true, card: { status: "Acceptance" } });
  });

  it("stays the user's for a story that isn't merged, as before", () => {
    const waiting = withShot(inReview());
    expect(values(waiting)).toContain("Acceptance");
    expect(toAcceptance(waiting)).toMatchObject({ ok: true });
  });

  it("comes with the clear, and Done with it when the story was accepted before", () => {
    const waiting = merged(withShot(inReview()));
    expect(reviewCleared(waiting, reviewed, at(20)).status).toBe("Acceptance");
    const accepted = recordAcceptance(recordEvidence(waiting, "verified", "system", at(11)), true, "user", at(12));
    expect(reviewCleared(accepted, reviewed, at(20)).status).toBe("Done");
  });
});

describe("a merged story and its design review", () => {
  it("reaches neither Acceptance nor Done from another stage while the review is open", () => {
    const waiting = ready(merged(withShot(inReview())));
    const back = setStatus(waiting, "In Progress", "user", at(15));
    for (const card of [waiting, back]) {
      expect(values(card)).not.toContain("Acceptance");
      expect(values(card)).not.toContain("Done");
      expect(to(card, "Done").ok).toBe(false);
    }
    expect(to(back, "Acceptance")).toEqual({
      ok: false,
      error: "Can't move to Acceptance: move it to In Review and clear STORY-1's design review first.",
    });
    expect(to(back, "In Review").ok).toBe(true);
    const cleared = appendHistory(back, { at: at(16), field: "design-review", from: null, to: "cleared", by: "user" });
    expect(values(cleared)).toEqual(expect.arrayContaining(["Acceptance", "Done"]));
  });

  it("isn't asked for the review again between Acceptance and Done", () => {
    // Moved to Acceptance by the user before the merge, which needs no clear.
    const accepted = ready(merged(setStatus(withShot(inReview()), "Acceptance", "user", at(5))));
    expect(to(accepted, "Done")).toMatchObject({ ok: true, card: { status: "Done" } });
    expect(to(setStatus(accepted, "Done", "user", at(15)), "Acceptance").ok).toBe(true);
  });

  it("is moved to Done from Acceptance once nothing else is missing", () => {
    const waiting = merged(setStatus(inReview(), "Acceptance", "user", at(5)));
    expect(mergedNext(recordAcceptance(waiting, true, "user", at(12)), reviewed)).toBeNull();
    const card = ready(waiting);
    expect(mergedNext(card, reviewed)).toEqual({ do: "move", stage: "Done" });
    const view = normalizeCardView(JSON.parse(JSON.stringify(buildCardView(onBranch(card), false, ctx(card)))))!;
    expect(view).toMatchObject({ moveOnBranch: true, mergedNext: { do: "move", stage: "Done" } });
    expect(view.statusOptions.map((o) => o.value)).toEqual(["Acceptance", "Done"]);
  });
});

describe("the card of a story merged in review", () => {
  it("offers only that move when nothing has its branch checked out", () => {
    const card = merged(inReview());
    expect(movesOnBranch(onBranch(card), reviewed)).toBe(true);
    const view = normalizeCardView(JSON.parse(JSON.stringify(buildCardView(onBranch(card), false, ctx(card)))))!;
    expect(view).toMatchObject({ moveOnBranch: true, mergedNext: { do: "move", stage: "Acceptance" } });
    expect(view.statusOptions.map((o) => o.value)).toEqual(["In Review", "Acceptance"]);
    expect(view.readOnly).not.toBeNull();
    const waiting = merged(withShot(inReview()));
    const closed = buildCardView(onBranch(waiting), false, ctx(waiting));
    expect(closed.statusOptions.map((o) => o.value)).toEqual(["In Review"]);
    expect(closed.mergedNext?.do).toBe("clear");
  });

  it("says what is next where it is checked out, with every move", () => {
    const card = merged(inReview());
    const view = buildCardView(here(card), true, ctx(card));
    expect(view.mergedNext).toEqual({ do: "move", stage: "Acceptance" });
    expect(view.moveOnBranch).toBeUndefined();
    expect(view.statusOptions.map((o) => o.value)).toContain("In Progress");
    const waiting = inReview();
    expect(buildCardView(here(waiting), true, ctx(waiting)).mergedNext).toBeUndefined();
  });

  it("drops what isn't a next step from a wire frame", () => {
    const card = merged(inReview());
    const frame = { ...buildCardView(here(card), true, ctx(card)), mergedNext: { do: "delete", stage: "Done" } };
    expect(normalizeCardView(JSON.parse(JSON.stringify(frame)))?.mergedNext).toBeUndefined();
  });
});

describe("Send back of a merged story", () => {
  it("is refused and not offered in any stage, also when it was accepted and lost Verified", () => {
    const waiting = merged(setStatus(inReview(), "Acceptance", "user", at(5)));
    const lost = recordEvidence(
      recordAcceptance(recordEvidence(waiting, "verified", "system", at(11)), true, "user", at(12)),
      "unverified",
      "system",
      at(13),
    );
    for (const card of [merged(inReview()), waiting, lost]) {
      expect(sendBackRefusal(card, "STORY-1", reviewed)).toBe(ACCEPT_MESSAGES.merged("STORY-1"));
      const view = buildCardView(here(card), true, ctx(card));
      expect(view.sendBack).toBeUndefined();
      expect(view.gaps.map((g) => g.action)).not.toContain("send-back");
    }
    const open = setStatus(inReview(), "Acceptance", "user", at(5));
    expect(sendBackRefusal(open, "STORY-1", reviewed)).toBeNull();
  });

  it("isn't named where the Dev Lead chat of its design review is gone", () => {
    expect(DESIGN_REVIEW_COPY.leadGone("STORY-1", true)).toBe(
      "The Dev Lead chat that started STORY-1 is gone. Clear the review.",
    );
    expect(DESIGN_REVIEW_COPY.leadGone("STORY-1")).toContain("or send STORY-1 back");
  });
});
