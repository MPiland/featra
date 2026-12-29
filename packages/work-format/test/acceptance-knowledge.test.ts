/**
 * STORY-98: Send back on an accepted story whose Verified was lost after the Accept, and Accept on a bug its feature's
 * branch owns. The rules over a card, run for real; only the card data is built here (fixtures.ts calls work-format's
 * own constructors). Split from acceptance.test.ts (STORY-23).
 */
import { describe, expect, it } from "vitest";
import {
  acceptanceRefusal,
  acceptedWithKnowledge,
  acceptsOnBranch,
  acceptedStory,
  ACCEPT_MESSAGES,
  buildCardView,
  buildWorkList,
  changeId,
  evidenceState,
  handedIn,
  MAIN,
  mergedStory,
  nextHandIn,
  normalizeCardView,
  recordEvidence,
  sendBackRefusal,
  sentBackStory,
  UNVERIFIED,
  type Card,
  type KnowledgeChange,
  type ProjectConfig,
} from "../src/index.ts";
import { at, config, feature as featureCard, moves, story } from "./fixtures.ts";

const waiting = (): Card => moves(story("STORY-1", "FEAT-1"), [1, "In Progress"], [2, "In Review"], [3, "Acceptance"]);
const verified = (card: Card) => recordEvidence(card, "verified", "system", at(4));
const viewOf = (card: Card) =>
  buildCardView({ card, owner: MAIN, shownFrom: MAIN, path: "c.md" }, true, { config, cards: [card] });
const lenient: ProjectConfig = { ...config, requireAccept: false };

describe("Send back after Verified was lost (STORY-98)", () => {
  // STORY-98: an Accept whose knowledge commit then fails its checks leaves the story accepted and unverified; Merge
  // refuses it, so Send back is the way out. It clears the Accept, and the user accepts again once it's fixed.
  it("takes back an accepted story whose Verified was lost, clearing the Accept (STORY-98)", () => {
    // Accepted with knowledge that moved its branch: Verified withdrawn, and its checks then fail on the new commit.
    const accepted = acceptedWithKnowledge(verified(waiting()), config, null, "moved", at(5));
    expect(evidenceState(accepted)).toMatchObject({ accepted: true, verified: false });
    expect(sendBackRefusal(accepted, "STORY-1", config)).toBeNull();
    // Accepted before its checks ever passed, it waits for them: Send back stays refused (AC4).
    const waitingForChecks = acceptedStory(waiting(), config, "user", at(5));
    expect(sendBackRefusal(waitingForChecks, "STORY-1", config)).toBe(ACCEPT_MESSAGES.accepted("STORY-1"));
    const back = sentBackStory(accepted, config, "Checks fail.", false, "user", at(6));
    expect(back.status).toBe("In Progress");
    expect(evidenceState(back).accepted).toBe(false);
    expect(normalizeCardView(JSON.parse(JSON.stringify(viewOf(accepted))))?.sendBack).toBe(true);
    expect(viewOf(waiting()).sendBack).toBeUndefined();
    const done = acceptedStory(verified(waiting()), config, "user", at(5));
    expect(done.status).toBe("Done");
    expect(sendBackRefusal(done, "STORY-1", config)).toBe(ACCEPT_MESSAGES.accepted("STORY-1"));
    const lenientAccepted = verified(acceptedStory(waiting(), lenient, "user", at(5)));
    expect(sendBackRefusal(lenientAccepted, "STORY-1", lenient)).toBe(ACCEPT_MESSAGES.accepted("STORY-1"));
  });

  it("refuses Send back on a story accepted while its checks re-run after an earlier Verified was lost", () => {
    const rerunning = recordEvidence(verified(waiting()), UNVERIFIED, "system", at(5));
    const accepted = acceptedStory(rerunning, config, "user", at(6));
    expect(evidenceState(accepted)).toMatchObject({ accepted: true, verified: false });
    expect(sendBackRefusal(accepted, "STORY-1", config)).toBe(ACCEPT_MESSAGES.accepted("STORY-1"));
    expect(viewOf(accepted).sendBack).toBeUndefined();
    // Verified again, then lost again after that Accept: now Send back is the way out.
    const lostAgain = recordEvidence(
      recordEvidence(accepted, "verified", "system", at(7)),
      UNVERIFIED,
      "system",
      at(8),
    );
    expect(sendBackRefusal(lostAgain, "STORY-1", config)).toBeNull();
  });

  it("records the knowledge commit's withdrawal after the Accept it follows", () => {
    const accepted = acceptedWithKnowledge(verified(waiting()), config, null, "moved", at(5));
    expect(accepted.history.slice(-2).map((e) => [e.field, e.to, e.by])).toEqual([
      ["accepted", "accepted", "user"],
      ["evidence", UNVERIFIED, "system"],
    ]);
  });

  it("records a withdrawal before the Accept when Verified was already behind, so Send back stays refused", () => {
    const accepted = acceptedWithKnowledge(verified(waiting()), config, null, "already", at(5));
    expect(accepted.history.slice(-2).map((e) => [e.field, e.to, e.by])).toEqual([
      ["evidence", UNVERIFIED, "system"],
      ["accepted", "accepted", "user"],
    ]);
    expect(evidenceState(accepted)).toMatchObject({ accepted: true, verified: false });
    expect(sendBackRefusal(accepted, "STORY-1", config)).toBe(ACCEPT_MESSAGES.accepted("STORY-1"));
  });
});

describe("a hand-in after Accept (STORY-98)", () => {
  const change: KnowledgeChange = { kind: "note", topic: "Unit suites", note: "Run them one at a time." };
  const records = [{ id: changeId(change), change, markers: [], removed: [] }];

  it("withdraws the Accept, by the system, when it leaves changes waiting for review", () => {
    const accepted = acceptedStory(waiting(), config, "user", at(5));
    const next = handedIn(accepted, nextHandIn(null, "pending", records), at(6));
    expect(evidenceState(next).accepted).toBe(false);
    expect(next.history.at(-1)).toEqual({ at: at(6), field: "accepted", from: null, to: "withdrawn", by: "system" });
    expect(acceptanceRefusal(next, "STORY-1", config)).toBeNull();
  });

  it("keeps the Accept when nothing waits for review, and records nothing on a card not accepted", () => {
    const accepted = acceptedStory(waiting(), config, "user", at(5));
    expect(evidenceState(handedIn(accepted, nextHandIn(null, "written", records), at(6))).accepted).toBe(true);
    const open = handedIn(waiting(), nextHandIn(null, "pending", records), at(6));
    expect(open.history).toEqual(waiting().history);
  });
});

describe("Accept on a bug its feature's branch owns (STORY-98)", () => {
  it("offers Accept on a bug its feature's branch owns, though no checkout has the branch (STORY-98)", () => {
    const bug = { ...waiting(), id: "BUG-1", type: "bug" as const };
    const feature = { kind: "feature" as const, branch: "feature/1-x" };
    const owned = (shownFrom: typeof feature | typeof MAIN) => ({
      card: bug,
      owner: feature,
      shownFrom,
      path: "BUG-1.md",
    });
    expect(acceptsOnBranch(owned(feature))).toBe(true);
    expect(acceptsOnBranch(owned(MAIN))).toBe(false);
    expect(acceptsOnBranch({ ...owned(feature), card: waiting() })).toBe(false);
    expect(acceptsOnBranch({ ...owned(feature), ownerUnread: true })).toBe(false);
    const list = buildWorkList({ cards: [owned(feature)], stale: [], problems: [] }, config, () => false);
    const rows = [...list.epics.flatMap((e) => e.features.flatMap((f) => f.stories)), ...(list.bugs ?? [])];
    expect(rows.map((s) => [s.id, s.awaiting])).toEqual([["BUG-1", true]]);
  });

  it("is so for a story merged before its Accept, which its card and its row offer (BUG-135)", () => {
    const owner = { kind: "feature" as const, branch: "feature/FEAT-1-a" };
    const merged = mergedStory(waiting(), owner.branch, "system", at(5));
    const owned = { card: merged, owner, shownFrom: owner, path: "STORY-1.md" };
    expect(acceptsOnBranch(owned)).toBe(true);
    expect(acceptsOnBranch({ ...owned, owner: MAIN })).toBe(false);

    const view = buildCardView(owned, false, { config, cards: [merged] });
    expect([view.awaiting, view.acceptOnBranch, view.merged]).toEqual([true, true, true]);
    const accepted = acceptedStory(merged, config, "user", at(6));
    const after = buildCardView({ ...owned, card: accepted }, false, { config, cards: [accepted] });
    expect([after.awaiting, after.acceptOnBranch]).toEqual([undefined, undefined]);
    // It has no folder to run its checks in, so Accept is all its card offers.
    expect(view.gaps.flatMap((g) => g.action ?? [])).toEqual(["accept"]);
    const parent = { ...owned, card: featureCard("FEAT-1", "active", null), path: "FEAT-1.md" };
    const list = buildWorkList({ cards: [parent, owned], stale: [], problems: [] }, config, () => false);
    const rows = list.epics.flatMap((e) => e.features.flatMap((f) => f.stories));
    expect(rows.map((s) => [s.id, s.awaiting])).toEqual([["STORY-1", true]]);
  });
});
