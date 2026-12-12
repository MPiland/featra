/**
 * Whose a bug's verdict is (STORY-100, PR #140 re-review): CI's replaces this computer's for the same commit, and the
 * card keeps which it holds, so a restart knows a verdict still waiting on CI, and one CI won't speak for. A Done bug
 * that CI then fails is reopened (the user's decision): back to Acceptance, its Accept withdrawn, by the system.
 */
import { describe, expect, it } from "vitest";
import {
  CI_REOPENED,
  ciQuiet,
  ciQuietEvent,
  ciVerdict,
  doneWaitsOnCi,
  evidenceState,
  withCheckEvidence,
  type Card,
  type CheckOutcome,
  recordAcceptance,
  recordEvidence,
} from "../src/index.ts";
import { at, config, moves, story } from "./fixtures.ts";

const bug = (status: string): Card => ({ ...moves(story("BUG-1", "FEAT-1"), [1, status]), type: "bug" });
const record = (card: Card, outcome: CheckOutcome, minutes = 5, cfg = config) =>
  withCheckEvidence(card, cfg, outcome, "system", at(minutes));
/** A bug the user accepted and that is Done on this computer's pass at `aaa`. */
const doneHere = () =>
  record(recordAcceptance(bug("Done"), true, "user", at(4)), { passed: true, acs: [], head: "aaa", source: "local" });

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

  it("reopens a Done bug when CI then fails it: Acceptance, its Accept withdrawn, by the system with a reason", () => {
    const done = doneHere();
    expect(doneWaitsOnCi(done, config)).toBe(true);
    const failed = record(done, { passed: false, acs: [], head: "aaa", source: "ci" }, 6);
    expect(failed.status).toBe("Acceptance");
    expect(evidenceState(failed)).toMatchObject({ verified: false, accepted: false, checkedHead: "aaa" });
    expect(ciVerdict(failed)).toBe(true);
    expect(failed.history.filter((e) => e.field === "reopened")).toEqual([
      { at: at(6), field: "reopened", from: "Done", to: CI_REOPENED, by: "system" },
    ]);
    expect(doneWaitsOnCi(failed, config)).toBe(false);
  });

  it("needs the user's Accept again once reopened, unless acceptance is off: then CI's pass takes it back to Done", () => {
    const failed = record(doneHere(), { passed: false, acs: [], head: "aaa", source: "ci" }, 6);
    expect(record(failed, { passed: true, acs: [], head: "bbb", source: "ci" }, 7).status).toBe("Acceptance");
    const off = { ...config, requireAccept: false };
    expect(record(failed, { passed: true, acs: [], head: "bbb", source: "ci" }, 7, off).status).toBe("Done");
  });

  it("doesn't reopen a Done bug on this computer's failure, or on CI's pass", () => {
    const done = doneHere();
    expect(record(done, { passed: false, acs: [], head: "bbb", source: "local" }, 6).status).toBe("Done");
    const passed = record(done, { passed: true, acs: [], head: "aaa", source: "ci" }, 6);
    expect(passed.status).toBe("Done");
    expect(doneWaitsOnCi(passed, config)).toBe(false);
  });

  it("waits on CI no more for a Done bug once its card says CI won't speak for its commit", () => {
    const done = doneHere();
    const quiet = recordEvidence(done, ciQuietEvent("aaa"), "system", at(6));
    expect(ciQuiet(quiet)).toBe(true);
    expect(doneWaitsOnCi(quiet, config)).toBe(false);
    // Quiet for another commit, or before a newer verdict, says nothing of this one.
    expect(ciQuiet(recordEvidence(done, ciQuietEvent("bbb"), "system", at(6)))).toBe(false);
    const newer = record(quiet, { passed: true, acs: [], head: "ccc", source: "local" }, 7);
    expect(ciQuiet(newer)).toBe(false);
  });
  it("isn't waiting on CI for a bug that isn't Done, or Done on CI's pass", () => {
    expect(
      doneWaitsOnCi(record(bug("In Review"), { passed: true, acs: [], head: "aaa", source: "local" }), config),
    ).toBe(false);
    const passed = record(bug("Done"), { passed: true, acs: [], head: "aaa", source: "ci" });
    expect(doneWaitsOnCi(passed, config)).toBe(false);
  });
});
