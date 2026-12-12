/**
 * Whose a bug's verdict is (STORY-100, PR #140 re-review): CI's replaces this computer's for the same commit, and the
 * card keeps which it holds, so a restart knows a verdict still waiting on CI. A Done bug stays Done when CI then fails;
 * the failure is what its card says.
 */
import { describe, expect, it } from "vitest";
import {
  buildCardView,
  ciVerdict,
  doneButCiFailed,
  doneWaitsOnCi,
  evidenceState,
  withCheckEvidence,
  type Card,
  type CheckOutcome,
  type OwnedCard,
} from "../src/index.ts";
import { GAP_COPY } from "../src/evidence-ladder.ts";
import { at, config, moves, story } from "./fixtures.ts";

const bug = (status: string): Card => ({ ...moves(story("BUG-1", "FEAT-1"), [1, status]), type: "bug" });
const record = (card: Card, outcome: CheckOutcome, minutes = 5) =>
  withCheckEvidence(card, config, outcome, "system", at(minutes));

describe("a bug's verdict", () => {
  it("is this computer's until CI's for the same commit replaces it", () => {
    const local = record(bug("In Review"), { passed: true, acs: [], head: "aaa", source: "local" });
    expect(ciVerdict(local)).toBe(false);
    const ci = record(local, { passed: false, acs: [], head: "aaa", source: "ci" }, 6);
    expect(ciVerdict(ci)).toBe(true);
    expect(evidenceState(ci)).toMatchObject({ verified: false, checkedHead: "aaa" });
  });

  it("is CI's once only: reading the same verdict again records nothing", () => {
    const ci = record(bug("In Review"), { passed: true, acs: [], head: "aaa", source: "ci" });
    expect(ciVerdict(ci)).toBe(true);
    expect(record(ci, { passed: true, acs: [], head: "aaa", source: "ci" }, 6)).toBe(ci);
  });

  it("is this computer's again when it checks the commit after CI did", () => {
    const ci = record(bug("In Review"), { passed: true, acs: [], head: "aaa", source: "ci" });
    const local = record(ci, { passed: true, acs: [], head: "aaa", source: "local" }, 6);
    expect(ciVerdict(local)).toBe(false);
    expect(evidenceState(local).checkedHead).toBe("aaa");
  });

  it("isn't CI's for a newer commit that CI hasn't checked", () => {
    const ci = record(bug("In Review"), { passed: true, acs: [], head: "aaa", source: "ci" });
    expect(ciVerdict(record(ci, { passed: true, acs: [], head: "bbb", source: "local" }, 6))).toBe(false);
  });

  it("leaves a Done bug Done when CI then fails it, says so, and waits on CI until it passes", () => {
    const done = record(bug("Done"), { passed: true, acs: [], head: "aaa", source: "local" });
    expect(doneWaitsOnCi(done, config)).toBe(true);
    expect(doneButCiFailed(done, config)).toBe(false);
    const failed = record(done, { passed: false, acs: [], head: "aaa", source: "ci" }, 6);
    expect(failed.status).toBe("Done");
    const owner = { kind: "feature" as const, branch: "feature/1" };
    const owned: OwnedCard = { card: failed, owner, shownFrom: owner, path: ".featra/cards/BUG-1.md" };
    const gaps = buildCardView(owned, false, { config, cards: [failed] }).gaps;
    expect(gaps).toEqual([{ step: "verified", text: GAP_COPY.ciFailedDone, action: null }]);
    expect(buildCardView({ ...owned, card: done }, false, { config, cards: [done] }).gaps).toEqual([]);
    expect(doneWaitsOnCi(failed, config)).toBe(true);
    expect(doneButCiFailed(failed, config)).toBe(true);
    const turned = record(failed, { passed: true, acs: [], head: "aaa", source: "ci" }, 7);
    expect(turned.status).toBe("Done");
    expect(doneWaitsOnCi(turned, config)).toBe(false);
    expect(doneButCiFailed(turned, config)).toBe(false);
  });

  it("isn't waiting on CI for a bug that isn't Done, or Done on CI's pass", () => {
    expect(
      doneWaitsOnCi(record(bug("In Review"), { passed: true, acs: [], head: "aaa", source: "local" }), config),
    ).toBe(false);
    const passed = record(bug("Done"), { passed: true, acs: [], head: "aaa", source: "ci" });
    expect(doneWaitsOnCi(passed, config)).toBe(false);
    expect(doneButCiFailed(passed, config)).toBe(false);
  });
});
