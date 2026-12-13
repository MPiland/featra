/**
 * Whose a bug's verdict is (STORY-100, PR #140 re-review): CI's replaces this computer's for the same commit, and the
 * card keeps which it holds, so a restart knows a verdict still waiting on CI. A Done bug
 * that CI then fails is reopened (the user's decision): back to Acceptance, its Accept withdrawn, by the system.
 */
import { describe, expect, it } from "vitest";
import {
  CI_REOPENED,
  ciLater,
  ciLaterEvent,
  ciVerdict,
  doneWaitsOnCi,
  evidenceState,
  withCheckEvidence,
  type Card,
  type CheckOutcome,
  recordAcceptance,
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

  it("isn't waiting on CI for a bug that isn't Done, or Done on CI's pass", () => {
    expect(
      doneWaitsOnCi(record(bug("In Review"), { passed: true, acs: [], head: "aaa", source: "local" }), config),
    ).toBe(false);
    const passed = record(bug("Done"), { passed: true, acs: [], head: "aaa", source: "ci" });
    expect(doneWaitsOnCi(passed, config)).toBe(false);
  });

  it("stands for good once CI reported on a later commit only: settled, still this computer's, and kept Done", () => {
    const later = { passed: null, acs: [], head: "aaa", source: "ci-later" } as const;
    const settled = record(doneHere(), later, 6);
    expect(ciLater(settled)).toBe(true);
    expect(ciVerdict(settled)).toBe(false);
    expect(doneWaitsOnCi(settled, config)).toBe(false);
    expect(settled.status).toBe("Done");
    expect(evidenceState(settled)).toMatchObject({ verified: true, accepted: true, checkedHead: "aaa" });
    expect(settled.history.at(-1)).toEqual({
      at: at(6),
      field: "evidence",
      from: null,
      to: ciLaterEvent("aaa"),
      by: "system",
    });
    // Once only, and never for a commit the verdict isn't for.
    expect(record(settled, later, 7)).toBe(settled);
    expect(record(doneHere(), { ...later, head: "bbb" }, 6)).toEqual(doneHere());
  });

  it("isn't settled by a later commit's CI once this computer checks another commit", () => {
    const settled = record(doneHere(), { passed: null, acs: [], head: "aaa", source: "ci-later" }, 6);
    expect(ciLater(record(settled, { passed: true, acs: [], head: "bbb", source: "local" }, 7))).toBe(false);
  });
});
