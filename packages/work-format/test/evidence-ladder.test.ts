import { describe, expect, it } from "vitest";
import {
  acStanding,
  evidenceGaps,
  evidenceLadder,
  GAP_COPY,
  LADDER_STEPS,
  normalizeGaps,
  normalizeLadder,
  type AcProof,
  type GapFacts,
  type LadderMarks,
} from "../src/evidence-ladder.ts";
import { buildCardView, normalizeCardView, provenEvent, recordEvidence, setStatus, type Card } from "../src/index.ts";
import type { CardChecks } from "../src/checks-types.ts";
import { at, config, feature, story } from "./fixtures.ts";

const none: LadderMarks = { reported: false, verified: false, proven: false, accepted: false };

describe("evidenceLadder", () => {
  it("holds no step and has no level on a card with no evidence", () => {
    const ladder = evidenceLadder(none, ["none", "linked"]);
    expect(ladder.level).toBeNull();
    expect(ladder.steps).toEqual(LADDER_STEPS.map((step) => ({ step, held: false })));
    expect(ladder.proven).toEqual({ done: 0, total: 2 });
  });

  it.each([
    ["reported", { ...none, reported: true }],
    ["verified", { ...none, reported: true, verified: true }],
    ["proven", { ...none, verified: true, proven: true }],
    ["accepted", { reported: true, verified: true, proven: true, accepted: true }],
  ] as const)("its level is the highest step held: %s", (level, marks) => {
    expect(evidenceLadder(marks, []).level).toBe(level);
  });

  it("holds each step by its own mark only: Verified without an agent's report leaves Reported unheld", () => {
    const ladder = evidenceLadder({ ...none, verified: true }, []);
    expect(ladder.steps.find((s) => s.step === "reported")?.held).toBe(false);
    expect(ladder.level).toBe("verified");
  });

  it("counts the proven criteria", () => {
    expect(evidenceLadder(none, ["passed", "failed", "passed"]).proven).toEqual({ done: 2, total: 3 });
  });
});

describe("acStanding", () => {
  it.each<[boolean, AcProof, string]>([
    [true, "passed", "proven"],
    [false, "passed", "proven"],
    [true, "linked", "reported"],
    [true, "failed", "reported"],
    [true, "missing", "reported"],
    [true, "none", "reported"],
    [false, "linked", "open"],
    [false, "none", "open"],
  ])("ticked %s with proof %s stands %s", (done, proof, standing) => {
    expect(acStanding(done, proof)).toBe(standing);
  });
});

const facts = (over: Partial<GapFacts>): GapFacts => ({
  type: "story",
  inReview: true,
  marks: { ...none, reported: true },
  proofs: ["passed"],
  awaiting: false,
  ...over,
});
const checks = (over: Partial<CardChecks>): CardChecks => ({
  running: false,
  idle: null,
  last: null,
  failedAcs: [],
  note: null,
  ...over,
});
const verifiedGap = (over: Partial<GapFacts>) => evidenceGaps(facts(over)).find((g) => g.step === "verified");

describe("evidenceGaps", () => {
  it("says nothing outside review, or for a feature or epic", () => {
    expect(evidenceGaps(facts({ inReview: false }))).toEqual([]);
    expect(evidenceGaps(facts({ type: "feature" }))).toEqual([]);
    expect(evidenceGaps(facts({ type: "epic" }))).toEqual([]);
  });

  it("asks for nothing once every step it can ask for is held", () => {
    const marks = { reported: true, verified: true, proven: true, accepted: true };
    expect(evidenceGaps(facts({ marks, awaiting: true }))).toEqual([]);
  });

  it("covers a bug as a story", () => {
    expect(evidenceGaps(facts({ type: "bug" })).map((g) => g.step)).toEqual(["verified"]);
  });

  describe("Verified, with checks on this computer", () => {
    it("offers Run checks when they haven't run", () => {
      expect(verifiedGap({ checks: checks({}) })).toEqual({
        step: "verified",
        text: GAP_COPY.checksNotRun,
        action: "run-checks",
      });
    });

    it("offers Run checks again when the last run failed", () => {
      const last = { passed: false, command: "pnpm check", at: at(1), output: "" };
      expect(verifiedGap({ checks: checks({ last }) })).toMatchObject({
        text: GAP_COPY.checksFailed,
        action: "run-checks",
      });
    });

    it("offers nothing while they run", () => {
      expect(verifiedGap({ checks: checks({ running: true }) })).toMatchObject({
        text: GAP_COPY.checksRunning,
        action: null,
      });
    });

    it("says why nothing runs, with no action, when no check command is set", () => {
      const gap = verifiedGap({ checks: checks({ idle: "No check command is set." }) });
      expect(gap).toMatchObject({ text: GAP_COPY.checksIdle("No check command is set."), action: null });
    });
  });

  describe("Verified, with checks in CI", () => {
    const pr = { status: null, create: false, opening: false, note: null };
    it("offers Create PR when the story has none", () => {
      expect(verifiedGap({ prState: { ...pr, create: true } })).toMatchObject({
        text: GAP_COPY.noPr,
        action: "create-pr",
      });
    });

    it("says the PR is opening", () => {
      expect(verifiedGap({ prState: { ...pr, opening: true } })).toMatchObject({
        text: GAP_COPY.prOpening,
        action: null,
      });
    });

    it.each([
      ["failing", GAP_COPY.prFailing],
      ["pending", GAP_COPY.prPending],
    ] as const)("says the PR's checks are %s", (state, text) => {
      const status = { state: "open" as const, checks: state };
      expect(verifiedGap({ prState: { ...pr, status } })).toMatchObject({ text, action: null });
    });

    it("says no checks have passed when nothing is known", () => {
      expect(verifiedGap({})).toMatchObject({ text: GAP_COPY.noCi, action: null });
    });
  });

  describe("Proven", () => {
    const marks = { ...none, reported: true, verified: true };
    it("names each criterion without a passing test, by why", () => {
      const gaps = evidenceGaps(facts({ marks, proofs: ["passed", "failed", "missing", "linked", "none", "none"] }));
      expect(gaps).toEqual([
        {
          step: "proven",
          text: "Not proven: 1 failed, 1 not in CI's report, 1 not run yet, 2 with no linked test.",
          action: null,
        },
      ]);
    });

    it("offers Run checks on this computer when a linked test can run", () => {
      const gap = evidenceGaps(facts({ marks, proofs: ["linked"], checks: checks({}) }))[0];
      expect(gap?.action).toBe("run-checks");
    });

    it("offers Send back, while the story waits on the user, when no test is linked", () => {
      const gap = evidenceGaps(facts({ marks, proofs: ["none"], awaiting: true, checks: checks({}) }))[0];
      expect(gap).toMatchObject({ step: "proven", action: "send-back" });
    });

    it("gives Run checks to the first gap only", () => {
      const gaps = evidenceGaps(facts({ marks: none, proofs: ["linked"], checks: checks({}) }));
      expect(gaps.map((g) => g.action)).toEqual(["run-checks", null]);
    });
  });

  it("asks for Accept while the story waits on the user", () => {
    const marks = { reported: true, verified: true, proven: true, accepted: false };
    expect(evidenceGaps(facts({ marks, awaiting: true }))).toEqual([
      { step: "accepted", text: GAP_COPY.notAccepted, action: "accept" },
    ]);
  });
});

describe("the ladder's checks for the client", () => {
  it("round-trip a ladder and gaps", () => {
    const ladder = evidenceLadder({ ...none, reported: true, verified: true }, ["passed", "none"]);
    expect(normalizeLadder(JSON.parse(JSON.stringify(ladder)))).toEqual(ladder);
    const gaps = evidenceGaps(facts({ checks: checks({}) }));
    expect(normalizeGaps(JSON.parse(JSON.stringify(gaps)))).toEqual(gaps);
  });

  it("drop what isn't a ladder or a gap", () => {
    expect(
      normalizeLadder({ level: "proven", steps: [{ step: "verified", held: true }], proven: { done: -1 } }),
    ).toEqual({ ...evidenceLadder({ ...none, verified: true }, []), level: null });
    expect(normalizeLadder(null)).toEqual(evidenceLadder(none, []));
    expect(
      normalizeGaps([
        { step: "x", text: "a" },
        { step: "proven", text: "" },
        { step: "proven", text: "b", action: "go" },
      ]),
    ).toEqual([{ step: "proven", text: "b", action: null }]);
  });
});

describe("buildCardView's ladder (STORY-79)", () => {
  const base: Card = {
    ...setStatus(story("STORY-4", "FEAT-2", { status: "In Progress" }), "In Review", "session:abc", at(5)),
    acs: [
      { text: "Opens", done: true, test: "e2e/a.spec.ts" },
      { text: "Saves", done: true, test: "test/x.test.ts" },
      { text: "Shows", done: false, test: null },
    ],
  };
  const worktree = { kind: "worktree" as const, branch: "story-4", path: "/w/story-4" };
  const view = (card: Card) =>
    buildCardView({ card, owner: worktree, shownFrom: worktree, path: "x.md" }, true, {
      config,
      cards: [feature("FEAT-2"), card],
    });

  it("shows a criterion an agent ticked without a passing linked test as Reported, not proven", () => {
    const v = view(recordEvidence(base, provenEvent(1), "system", at(9)));
    expect(v.acs.map((a) => a.standing)).toEqual(["proven", "reported", "open"]);
    expect(v.ladder).toMatchObject({ level: "reported", proven: { done: 1, total: 3 } });
  });

  it("says what is missing while in review, and round-trips through the client's check", () => {
    const v = view(base);
    expect(v.gaps.map((g) => g.step)).toEqual(["verified", "proven"]);
    expect(normalizeCardView(JSON.parse(JSON.stringify(v)))).toEqual(v);
  });
});
