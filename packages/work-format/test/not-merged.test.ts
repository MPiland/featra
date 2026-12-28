/**
 * STORY-60: an automatic merge that didn't happen, as the card records it and the card pane and the Work row show it.
 * The rules run for real; only the card data is built here (fixtures.ts calls work-format's own constructors).
 */
import { describe, expect, it } from "vitest";
import {
  buildCardView,
  buildWorkList,
  checkedEvent,
  MAIN,
  MERGE_COPY,
  MERGE_WAITS,
  MERGE_MESSAGES,
  mergedStory,
  normalizeCardView,
  normalizeWorkList,
  notMergedOf,
  notMergedStory,
  notMergedSummary,
  recordEvidence,
  setPr,
  setStatus,
  type Card,
  type OwnedCard,
} from "../src/index.ts";
import { at, config, feature, moves, story } from "./fixtures.ts";

const HEAD = "abc123";
const PR = "https://github.com/acme/app/pull/1";
const WHY = "Couldn't merge the PR: the base branch policy prohibits the merge.";
const inReview = (): Card => ({
  ...moves(story("STORY-1", "FEAT-1"), [1, "In Progress"], [2, "In Review"]),
  branch: "claude/story-1-x",
});
const refused = (card = inReview(), head = HEAD, why = WHY) => notMergedStory(card, head, why, "system", at(3));

describe("STORY-60: the not-merged record", () => {
  it("is a history event by system, from the commit tried, to why", () => {
    expect(refused().history.at(-1)).toEqual({ at: at(3), field: "not-merged", from: HEAD, to: WHY, by: "system" });
    expect(notMergedOf(refused())).toEqual({ head: HEAD, reason: WHY });
  });

  it("names the feature branch's tip too for a conflict, and stands or goes by the commit tried as any other", () => {
    const conflict = notMergedStory(inReview(), HEAD, WHY, "system", at(3), "fe1234");
    expect(conflict.history.at(-1)).toMatchObject({ field: "not-merged", from: `${HEAD}@fe1234`, to: WHY });
    expect(notMergedOf(conflict)).toEqual({ head: HEAD, tip: "fe1234", reason: WHY });
    expect(notMergedOf(recordEvidence(conflict, checkedEvent("def456"), "system", at(4)))).toBeNull();
  });

  it("is absent from a story that never failed to merge on its own", () => {
    expect(notMergedOf(inReview())).toBeNull();
  });

  it("stands when the story moves between stages, and when its checks settle again on the commit tried", () => {
    const moved = setStatus(refused(), "Acceptance", "user", at(4));
    expect(notMergedOf(moved)?.reason).toBe(WHY);
    const again = recordEvidence(refused(), checkedEvent(HEAD), "system", at(4));
    expect(notMergedOf(again)?.reason).toBe(WHY);
  });

  it("goes when its checks settle on another commit, or it merges", () => {
    expect(notMergedOf(recordEvidence(refused(), checkedEvent("def456"), "system", at(4)))).toBeNull();
    expect(notMergedOf(mergedStory(refused(), "feature/1-x", "user", at(4)))).toBeNull();
  });

  it("goes once a story refused for having no PR has one, and only that refusal does (BUG-92)", () => {
    const noPr = refused(inReview(), HEAD, MERGE_MESSAGES.noPr("STORY-1"));
    expect(notMergedOf(noPr)).not.toBeNull();
    expect(notMergedOf({ ...noPr, pr: PR })).toBeNull();
    expect(notMergedOf({ ...refused(), pr: PR })?.reason).toBe(WHY);
    expect(notMergedOf({ ...refused(noPr), pr: PR })?.reason).toBe(WHY);
  });

  it("goes once the story's PR gave way to another, unless it was a conflict (BUG-104)", () => {
    const withPr = setPr(inReview(), PR, "system", at(3));
    const other = "https://github.com/acme/app/pull/2";
    const elsewhere = refused(withPr, HEAD, MERGE_MESSAGES.prElsewhere("STORY-1", "release/1"));
    expect(notMergedOf(elsewhere)).not.toBeNull();
    expect(notMergedOf(setPr(elsewhere, other, "system", at(4)))).toBeNull();
    const conflict = notMergedStory(withPr, HEAD, WHY, "system", at(3), "fe1234");
    expect(notMergedOf(setPr(conflict, other, "system", at(4)))?.reason).toBe(WHY);
  });

  it("is the latest one when a story fails to merge on its own again", () => {
    const later = refused(recordEvidence(refused(), checkedEvent("def456"), "system", at(4)), "def456", "Later.");
    expect(notMergedOf(later)).toEqual({ head: "def456", reason: "Later." });
  });

  it("says what a merge that is still tried keeps waiting for, until that has passed (BUG-118)", () => {
    const waits = notMergedStory(inReview(), HEAD, WHY, "system", at(3), MERGE_WAITS);
    expect(notMergedOf(waits)).toEqual({ head: HEAD, tip: MERGE_WAITS, reason: WHY });
    expect(notMergedOf(notMergedStory(waits, HEAD, null, "system", at(4), MERGE_WAITS))).toBeNull();
    expect(notMergedOf(recordEvidence(waits, checkedEvent("def456"), "system", at(4)))).toBeNull();
  });

  it("is told to the Dev Lead with the feature branch, as the merged notice is", () => {
    expect(notMergedSummary("feature/1-x", WHY)).toBe(`feature/1-x, on its own. ${WHY}`);
  });
});

describe("STORY-60 AC4: the card pane and the Work row carry why", () => {
  const worktree = { kind: "worktree" as const, branch: "claude/story-1-x", path: "/wt/story-1" };
  const owned = (card: Card, owner: OwnedCard["owner"] = worktree): OwnedCard => ({
    card,
    owner,
    shownFrom: owner,
    path: ".featra/cards/x.md",
  });
  const view = (card: Card) => buildCardView(owned(card), true, { config, cards: [feature("FEAT-1"), card] });
  const rowOf = (card: Card) => {
    const resolution = { cards: [feature("FEAT-1", "active", null), card].map((c) => owned(c, MAIN)) };
    const list = buildWorkList({ ...resolution, stale: [], problems: [] }, config);
    return normalizeWorkList(JSON.parse(JSON.stringify(list))).epics[0]?.features[0]?.stories[0];
  };

  it("is in the card's view, through the socket, while it stands", () => {
    const shown = normalizeCardView(JSON.parse(JSON.stringify(view(refused()))));
    expect(shown?.notMerged).toBe(WHY);
    expect(view(inReview()).notMerged).toBeUndefined();
    expect(view(recordEvidence(refused(), checkedEvent("def456"), "system", at(4))).notMerged).toBeUndefined();
  });

  it("is on the story's row, through the socket, which its session reads", () => {
    expect(rowOf(refused())?.notMerged).toBe(WHY);
    expect(rowOf(inReview())?.notMerged).toBeUndefined();
  });

  it("reads as one short line", () => {
    expect(MERGE_COPY.notMerged(WHY)).toBe(`Didn't merge on its own. ${WHY}`);
  });
});
