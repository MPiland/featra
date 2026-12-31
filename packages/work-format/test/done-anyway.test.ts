/** BUG-133's rules: who may mark a story done anyway, and when; why it isn't Verified; and how its card reads after. */
import { describe, expect, it } from "vitest";
import { VERIFIED, UNVERIFIED } from "../src/evidence.ts";
import { evidenceLadder, normalizeLadder } from "../src/evidence-ladder.ts";
import {
  appendHistory,
  checkedEvent,
  checksFailedLast,
  checkTransition,
  doneAnywayWhy,
  evidenceState,
  MARK_DONE_MESSAGES,
  markDoneRefusal,
  markedDoneAnyway,
  mergedStory,
  parseCard,
  recordAcceptance,
  recordEvidence,
  serializeCard,
  setStatus,
  UNVERIFIED_WHY,
  unverifiedStory,
  whyUnverified,
  type Card,
  type ChecksOver,
} from "../src/index.ts";
import { at as atMinute, config, feature, story } from "./fixtures.ts";

const at = atMinute(5);
const WHY = UNVERIFIED_WHY.prFailed;
const merged = (card: Card) => mergedStory(card, "feature/1", "system", at);
const accepted = (card: Card) => recordAcceptance(card, true, "user", at);
const waiting = () => setStatus(story("STORY-1", "FEAT-1"), "Acceptance", "developer", at);
const stuck = () => merged(accepted(waiting()));
const done = () => markedDoneAnyway(stuck(), config, WHY, at);
const evidence = (card: Card, ...events: string[]) =>
  events.reduce((c, to) => appendHistory(c, { at, field: "evidence", from: null, to, by: "system" }), card);

describe("markDoneRefusal", () => {
  const id = "STORY-1";
  it("lets a story be finished that is accepted and merged, and not Verified", () => {
    expect(markDoneRefusal(stuck(), id, config)).toBeNull();
  });

  it.each<[string, Card | undefined, string]>([
    ["gone", undefined, MARK_DONE_MESSAGES.gone],
    ["a feature", feature("FEAT-1"), MARK_DONE_MESSAGES.notStory(id)],
    ["not accepted", merged(waiting()), MARK_DONE_MESSAGES.notAccepted(id)],
    ["not merged", accepted(waiting()), MARK_DONE_MESSAGES.notMerged(id)],
    ["Verified", recordEvidence(stuck(), VERIFIED, "system", at), MARK_DONE_MESSAGES.verified(id)],
    ["Done already", done(), MARK_DONE_MESSAGES.notWaiting(id, "Done")],
    ["in review", setStatus(stuck(), "In Review", "user", at), MARK_DONE_MESSAGES.notWaiting(id, "In Review")],
  ])("refuses one that is %s", (_, card, message) => {
    expect(markDoneRefusal(card, id, config)).toBe(message);
  });

  it("is no way for an agent, which still can't move the story to Done", () => {
    expect(checkTransition(stuck(), "Done", config).ok).toBe(false);
  });
});

const ran = (passed: boolean) => ({
  checks: { running: false, last: { passed } } as unknown as ChecksOver["checks"],
});

/** A pass in the folder that outlived the merge, on other work than was merged (BUG-145). */
const uncounted = { checks: { ...ran(true).checks, uncounted: true } as ChecksOver["checks"] };

describe("whyUnverified", () => {
  const over: ChecksOver = { where: "ci", hasPr: true, verdict: null, folder: false, failedLast: false };
  const running = { checks: { running: true, last: { passed: false } } as unknown as ChecksOver["checks"] };
  it.each<[string, Partial<ChecksOver>, string | null]>([
    ["CI failed", { verdict: "failing" }, UNVERIFIED_WHY.prFailed],
    ["no check ran in CI", { verdict: "none" }, UNVERIFIED_WHY.noneRan],
    ["it has no PR for CI", { hasPr: false }, UNVERIFIED_WHY.noneRan],
    ["CI still runs", { verdict: "pending" }, null],
    ["CI passed", { verdict: "passing" }, null],
    ["GitHub isn't read", {}, null],
    ["it isn't known where checks run", { where: null, verdict: "failing" }, null],
    ["local checks run", { where: "local", ...running }, null],
    ["local checks failed", { where: "local", folder: true, ...ran(false) }, UNVERIFIED_WHY.failed],
    ["local checks can still run", { where: "local", folder: true, failedLast: true }, null],
    ["local checks passed", { where: "local", folder: true, ...ran(true) }, null],
    ["they passed on other work", { where: "local", folder: true, ...uncounted }, UNVERIFIED_WHY.mergedNotPassed],
    ["local checks have nowhere to run", { where: "local" }, UNVERIFIED_WHY.cantRun],
    ["local checks failed, then their folder went", { where: "local", failedLast: true }, UNVERIFIED_WHY.failed],
    [
      "they passed on another commit, then their folder went",
      { where: "local", otherPassed: true },
      UNVERIFIED_WHY.mergedNotPassed,
    ],
    ["what was merged failed since", { where: "local", otherPassed: true, failedLast: true }, UNVERIFIED_WHY.failed],
    ["they failed now, and their folder went", { where: "local", ...ran(false) }, UNVERIFIED_WHY.failed],
  ])("when %s", (_, facts, why) => {
    expect(whyUnverified({ ...over, ...facts })).toBe(why);
  });
});

describe("checksFailedLast", () => {
  it.each<[string, string[], boolean]>([
    ["nothing ran", [], false],
    ["they failed", [checkedEvent("a1")], true],
    ["they passed", [VERIFIED, checkedEvent("a1")], false],
    ["they passed, then failed on another commit", [VERIFIED, UNVERIFIED, checkedEvent("b2")], true],
    ["they failed, then passed", [checkedEvent("a1"), VERIFIED], false],
    // The branch moved: that alone is no failure.
    ["Verified went without a new verdict", [VERIFIED, checkedEvent("a1"), UNVERIFIED], false],
  ])("when %s", (_, events, failed) => {
    expect(checksFailedLast(evidence(waiting(), ...events))).toBe(failed);
  });
});

describe("a story marked done anyway", () => {
  it("is Done by the user, keeps why, also as its file, and stays unverified", () => {
    const card = parseCard(serializeCard(done()));
    expect(card.status).toBe("Done");
    expect(evidenceState(card)).toMatchObject({ accepted: true, verified: false });
    expect(card.history.at(-2)).toEqual({ at, field: "done-anyway", from: null, to: WHY, by: "user" });
    expect(doneAnywayWhy(card, config)).toBe(WHY);
    expect(unverifiedStory(card, config)).toBe(true);
  });

  it("says so no more once it is Verified, or reopened and merged again", () => {
    const verified = recordEvidence(done(), VERIFIED, "system", at);
    expect(verified.status).toBe("Done");
    expect([doneAnywayWhy(verified, config), unverifiedStory(verified, config)]).toEqual([null, false]);
    const reopened = appendHistory(done(), { at, field: "reopened", from: null, to: "It fails", by: "user" });
    expect(doneAnywayWhy(reopened, config)).toBeNull();
    const again = setStatus(merged(reopened), "Done", "system", at);
    expect(doneAnywayWhy(again, config)).toBeNull();
  });
});

const heldAt = (ladder: { steps: { step: string; held: boolean }[] }) => ladder.steps.map((s) => s.held);

describe("its ladder", () => {
  const marks = { reported: true, verified: false, proven: true, accepted: true };
  it("reaches Accepted without Verified, and says so when read from the socket", () => {
    const ladder = evidenceLadder(marks, [], true);
    expect(ladder).toMatchObject({ level: "accepted", unverified: true });
    expect(heldAt(ladder)).toEqual([true, false, true, true]);
    expect(normalizeLadder(JSON.parse(JSON.stringify(ladder)))).toEqual(ladder);
  });

  it("is as any other once Verified, or where nothing says it isn't", () => {
    expect(evidenceLadder({ ...marks, verified: true }, [], true)).not.toHaveProperty("unverified");
    expect(heldAt(evidenceLadder(marks, []))).toEqual([true, true, true, true]);
  });
});
