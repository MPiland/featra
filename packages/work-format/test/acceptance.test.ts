/**
 * STORY-23: accepting a story or sending it back. The rules over a card, run for real; only the card data is built here
 * (fixtures.ts calls work-format's own constructors).
 */
import { describe, expect, it } from "vitest";
import {
  acceptedWithKnowledge,
  acceptanceRefusal,
  acceptsOnBranch,
  acceptedStory,
  ACCEPT_MESSAGES,
  awaitingAcceptance,
  buildCardView,
  buildWorkList,
  doneStage,
  evidenceState,
  isStopped,
  MAIN,
  normalizeCardView,
  normalizeWorkList,
  parseCard,
  reasonAsCriterion,
  recordEvidence,
  sendBackMessage,
  sendBackRefusal,
  sentBackStory,
  serializeCard,
  settleDone,
  stoppedStory,
  storySendBackParams,
  type Card,
  type ProjectConfig,
} from "../src/index.ts";
import { at, config, moves, story } from "./fixtures.ts";

const waiting = (): Card => moves(story("STORY-1", "FEAT-1"), [1, "In Progress"], [2, "In Review"], [3, "Acceptance"]);
const verified = (card: Card) => recordEvidence(card, "verified", "system", at(4));
const viewOf = (card: Card) =>
  buildCardView({ card, owner: MAIN, shownFrom: MAIN, path: "c.md" }, true, { config, cards: [card] });
const researcher = (card: Card): Card => ({ ...card, role: "researcher" });
const lenient: ProjectConfig = { ...config, requireAccept: false };

describe("awaiting acceptance (AC1)", () => {
  it("is a story in Acceptance that the user has not accepted", () => {
    expect(awaitingAcceptance(waiting(), config)).toBe(true);
    expect(awaitingAcceptance(acceptedStory(waiting(), config, "user", at(5)), config)).toBe(false);
  });

  it.each(["New", "In Progress", "In Review", "Done"])("is not a story in %s", (stage) => {
    expect(awaitingAcceptance(moves(story("STORY-1", "FEAT-1"), [1, stage]), config)).toBe(false);
  });

  // STORY-98 widened Accept to bugs ("Bugs work the same"): STORY-23's "is not a bug" is that story's rule reversed.
  it("is a bug in Acceptance too, which takes Accept but not Send back (STORY-98)", () => {
    const bug = moves(story("BUG-1", "FEAT-1", { type: "bug" }), [1, "Acceptance"]);
    expect(awaitingAcceptance(bug, config)).toBe(true);
    expect(acceptanceRefusal(bug, "BUG-1", config)).toBeNull();
    expect(sendBackRefusal(bug, "BUG-1", config)).toBe(ACCEPT_MESSAGES.notStory("BUG-1"));
    expect(evidenceState(acceptedStory(bug, config, "user", at(5))).accepted).toBe(true);
    expect(awaitingAcceptance(acceptedStory(bug, config, "user", at(5)), config)).toBe(false);
  });

  it("is not a story in a project with no Acceptance stage", () => {
    const stages = config.stages.filter((s) => s.name !== "Acceptance");
    expect(awaitingAcceptance(waiting(), { ...config, stages })).toBe(false);
  });

  it("shows on the Work row and the card view, and survives the socket", () => {
    const cards = [waiting(), moves(story("STORY-2", "FEAT-1"), [1, "In Progress"])];
    const owned = cards.map((card) => ({ card, owner: MAIN, shownFrom: MAIN, path: `${card.id}.md` }));
    const rows = buildWorkList({ cards: owned, stale: [], problems: [] }, config).epics.flatMap((e) =>
      e.features.flatMap((f) => f.stories),
    );
    expect(rows.map((r) => [r.id, r.awaiting])).toEqual([
      ["STORY-1", true],
      ["STORY-2", false],
    ]);
    expect(
      normalizeWorkList(JSON.parse(JSON.stringify(buildWorkList({ cards: owned, stale: [], problems: [] }, config)))),
    ).toEqual(buildWorkList({ cards: owned, stale: [], problems: [] }, config));
    const view = (i: number) => buildCardView(owned[i] as (typeof owned)[number], true, { config, cards });
    expect(view(0).awaiting).toBe(true);
    expect(view(1).awaiting).toBeUndefined();
    expect(normalizeCardView(JSON.parse(JSON.stringify(view(0))))?.awaiting).toBe(true);
  });
});

describe("Accept (AC2)", () => {
  it("records Accepted in the card's history, by the user", () => {
    const next = acceptedStory(waiting(), config, "user", at(5));
    expect(next.history.find((e) => e.field === "accepted")).toEqual({
      at: at(5),
      field: "accepted",
      from: null,
      to: "accepted",
      by: "user",
    });
    expect(evidenceState(next).accepted).toBe(true);
  });

  it("leaves an unverified story in Acceptance, since nothing has Verified it", () => {
    const next = acceptedStory(waiting(), config, "user", at(5));
    expect(next.status).toBe("Acceptance");
    expect(next.history.filter((e) => e.field === "status")).toHaveLength(4);
  });

  it("moves a verified story to Done, recording the move by the user", () => {
    const next = acceptedStory(verified(waiting()), config, "user", at(5));
    expect(next.status).toBe("Done");
    expect(next.history.at(-1)).toEqual({ at: at(5), field: "status", from: "Acceptance", to: "Done", by: "user" });
  });

  it("moves a Researcher story to Done on Accept alone, since research has no CI", () => {
    const next = acceptedStory(researcher(waiting()), config, "user", at(5));
    expect(next.status).toBe("Done");
  });

  it("needs Verified alone when the project does not require Accept", () => {
    // requireAccept off: Verified alone gates Done, so an Accept on an unverified story still waits.
    expect(acceptedStory(waiting(), lenient, "user", at(5)).status).toBe("Acceptance");
    expect(acceptedStory(verified(waiting()), lenient, "user", at(5)).status).toBe("Done");
  });

  it("survives a round trip through the card file", () => {
    const next = acceptedStory(verified(waiting()), config, "user", at(5));
    expect(parseCard(serializeCard(next)).history).toEqual(next.history);
  });
});

describe("settling to Done once Verified arrives (AC2, the rule STORY-11 and STORY-56 reuse)", () => {
  it("moves an accepted story the moment it is verified", () => {
    const accepted = acceptedStory(waiting(), config, "user", at(5));
    expect(settleDone(accepted, config, "system", at(6))).toBe(accepted);
    const next = settleDone(verified(accepted), config, "system", at(7));
    expect(next.status).toBe("Done");
    expect(next.history.at(-1)).toMatchObject({ field: "status", to: "Done", by: "system" });
  });

  it("does nothing for a verified story the user has not accepted", () => {
    const card = verified(waiting());
    expect(settleDone(card, config, "system", at(6))).toBe(card);
  });

  it.each(["In Progress", "In Review"])("only moves a story that waits in Acceptance, not one in %s", (stage) => {
    const card = verified(acceptedStory(moves(story("STORY-1", "FEAT-1"), [1, stage]), config, "user", at(5)));
    expect(settleDone(card, config, "system", at(6))).toBe(card);
  });

  it("does nothing for a feature or when the project has no done stage", () => {
    const card = verified(acceptedStory(waiting(), config, "user", at(5)));
    expect(doneStage(config)).toBe("Done");
    expect(settleDone({ ...card, type: "feature" }, config, "system", at(6)).status).toBe("Acceptance");
    const stages = config.stages.filter((s) => s.category !== "done");
    expect(doneStage({ ...config, stages })).toBeNull();
    expect(settleDone(card, { ...config, stages }, "system", at(6))).toBe(card);
  });
});

describe("refusals", () => {
  it("names why Accept and Send back can't be used", () => {
    expect(acceptanceRefusal(waiting(), "STORY-1", config)).toBeNull();
    expect(acceptanceRefusal(undefined, "STORY-1", config)).toBe(ACCEPT_MESSAGES.gone);
    expect(acceptanceRefusal({ ...waiting(), type: "feature" }, "FEAT-1", config)).toBe(
      ACCEPT_MESSAGES.notStory("FEAT-1"),
    );
    expect(acceptanceRefusal(moves(story("STORY-1", "FEAT-1"), [1, "In Progress"]), "STORY-1", config)).toBe(
      ACCEPT_MESSAGES.notWaiting("STORY-1", "In Progress"),
    );
  });

  it("refuses a story that is already accepted, so Send back is gone after Accept (AC4)", () => {
    const accepted = acceptedStory(waiting(), config, "user", at(5));
    expect(acceptanceRefusal(accepted, "STORY-1", config)).toBe(ACCEPT_MESSAGES.accepted("STORY-1"));
  });
});

describe("Send back (AC3)", () => {
  const reason = "  It loses the draft\nwhen I close the pane.  ";

  it("returns the story to In Progress and logs the reason as written, by the user", () => {
    const next = sentBackStory(waiting(), config, reason, false, "user", at(5));
    expect(next.status).toBe("In Progress");
    const events = next.history.slice(-2);
    expect(events[0]).toEqual({
      at: at(5),
      field: "sent-back",
      from: null,
      to: "It loses the draft\nwhen I close the pane.",
      by: "user",
    });
    expect(events[1]).toEqual({ at: at(5), field: "status", from: "Acceptance", to: "In Progress", by: "user" });
    expect(next.acs).toEqual(waiting().acs);
  });

  it("adds the reason as a new, unchecked acceptance criterion on one line, with a content event, when asked", () => {
    const base = { ...waiting(), acs: [{ text: "It opens", done: true, test: "a > b" }] };
    const next = sentBackStory(base, config, reason, true, "user", at(5));
    expect(next.acs).toEqual([
      { text: "It opens", done: true, test: "a > b" },
      { text: "It loses the draft when I close the pane.", done: false, test: null },
    ]);
    expect(next.history.at(-1)).toEqual({
      at: at(5),
      field: "content",
      from: JSON.stringify({ criteria: ["It opens"] }),
      to: "criteria",
      by: "user",
    });
    expect(parseCard(serializeCard(next)).acs.at(-1)?.text).toBe("It loses the draft when I close the pane.");
  });

  it("clears a Stopped mark, since the user is directing the session again", () => {
    const stopped = stoppedStory(waiting(), "user", at(4));
    expect(isStopped(stopped)).toBe(true);
    expect(isStopped(sentBackStory(stopped, config, "Fix it.", false, "user", at(5)))).toBe(false);
  });

  it("leaves the history before it untouched", () => {
    const before = waiting();
    expect(
      sentBackStory(before, config, "Fix it.", true, "user", at(5)).history.slice(0, before.history.length),
    ).toEqual(before.history);
  });

  // STORY-98: an Accept whose knowledge commit then fails its checks leaves the story accepted and unverified; Merge
  // refuses it, so Send back is the way out. It clears the Accept, and the user accepts again once it's fixed.
  it("takes back an accepted story whose Verified was lost, clearing the Accept (STORY-98)", () => {
    // Accepted with knowledge that moved its branch: Verified withdrawn, and its checks then fail on the new commit.
    const accepted = acceptedWithKnowledge(verified(waiting()), config, null, true, at(5));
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

  it("reads a criterion as one line", () => {
    expect(reasonAsCriterion("  a\n\n b\t c ")).toBe("a b c");
  });

  it("is told to the session as a short message naming the story", () => {
    expect(sendBackMessage("STORY-1", "  Too slow. ")).toBe("Sent back STORY-1: Too slow.");
  });

  it("reads the request off the socket, with the criterion off unless asked", () => {
    expect(storySendBackParams({ dir: "d", id: "STORY-1", reason: "x" })).toEqual({
      dir: "d",
      id: "STORY-1",
      reason: "x",
      addCriterion: false,
    });
    expect(storySendBackParams({ dir: "d", id: "STORY-1", reason: "x", addCriterion: true })?.addCriterion).toBe(true);
    expect(storySendBackParams({ dir: "d", id: "STORY-1" })).toBeNull();
  });
});

const signOff = () => moves(story("STORY-1", "FEAT-1"), [1, "Building"], [2, "Sign-off"]);

describe("a project that names its stages differently (the stage is found by position and category)", () => {
  const renamed: ProjectConfig = {
    ...config,
    stages: [
      { name: "Todo", category: "not-started" },
      { name: "Building", category: "active" },
      { name: "Checking", category: "active" },
      { name: "Sign-off", category: "active" },
      { name: "Shipped", category: "done" },
    ],
  };

  it("waits in the last stage before the first done one, whatever it is called", () => {
    expect(awaitingAcceptance(signOff(), renamed)).toBe(true);
    expect(awaitingAcceptance(moves(story("STORY-1", "FEAT-1"), [1, "Checking"]), renamed)).toBe(false);
    // A stage that happens to be called Acceptance is not the acceptance stage here.
    expect(awaitingAcceptance(moves(story("STORY-1", "FEAT-1"), [1, "Acceptance"]), renamed)).toBe(false);
  });

  it("settles an accepted, verified story to the done stage", () => {
    const next = acceptedStory(verified(signOff()), renamed, "user", at(5));
    expect(next.status).toBe("Shipped");
  });

  it("sends a story back to the first active stage", () => {
    const next = sentBackStory(signOff(), renamed, "Fix it.", false, "user", at(5));
    expect(next.status).toBe("Building");
    expect(next.history.at(-1)).toMatchObject({ field: "status", from: "Sign-off", to: "Building" });
  });
});

describe("the Work row follows the card pane on read-only copies (AC1)", () => {
  it("offers Accept and Send back only where the owner's copy can be edited", () => {
    const card = waiting();
    const owned = [{ card, owner: MAIN, shownFrom: MAIN, path: `${card.id}.md` }];
    const rows = (canEdit?: () => boolean) =>
      buildWorkList({ cards: owned, stale: [], problems: [] }, config, canEdit).epics.flatMap((e) =>
        e.features.flatMap((f) => f.stories.map((s) => s.awaiting)),
      );
    expect(rows()).toEqual([true]);
    expect(rows(() => true)).toEqual([true]);
    expect(rows(() => false)).toEqual([false]);
  });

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
});
