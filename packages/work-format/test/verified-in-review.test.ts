/**
 * BUG-140: Verified is empty on a story or bug whenever its card says "Not verified", for every reason it can say, and
 * the card and its Work row agree. Every case is asked of both, as the window has them. BUG-154: Proven likewise is empty
 * on an accepted one until every criterion has a passing test.
 */
import { describe, expect, it } from "vitest";
import {
  buildCardView,
  buildWorkList,
  markedDoneAnyway,
  mergedStory,
  normalizeCardView,
  normalizeWorkList,
  provenEvent,
  recordAcceptance,
  recordEvidence,
  setStatus,
  type Card,
  type CardPr,
  type ProjectConfig,
} from "../src/index.ts";
import type { CardChecks } from "../src/checks-types.ts";
import { VERIFIED } from "../src/evidence.ts";
import { GAP_COPY, type EvidenceLadder } from "../src/evidence-ladder.ts";
import type { PrChecks } from "../src/prs-types.ts";
import { at, config, feature, story } from "./fixtures.ts";

const worktree = { kind: "worktree" as const, branch: "story-4", path: "/w/story-4" };

/** What the server knows of the card's checks: on this computer, or its PR's as read. */
interface Known {
  here?: CardChecks;
  pr?: CardPr;
}
const here = (over: Partial<CardChecks> = {}): Known => ({
  here: { running: false, idle: null, last: null, failedAcs: [], note: null, ...over },
});
const pr = (over: Partial<CardPr>): Known => ({
  pr: { status: null, create: false, opening: false, note: null, ...over },
});
const prChecks = (checks: PrChecks, state: "open" | "merged" = "open") => pr({ status: { state, checks } });
const last = { passed: false, command: "pnpm check", at: at(4), output: "" };

/** Everything the card can say is in the way of Verified, and what is known when it says it. */
const REASONS: [why: string, says: string, known: Known][] = [
  ["its PR's checks failed", GAP_COPY.prFailing, prChecks("failing")],
  ["its PR's checks run", GAP_COPY.prPending, prChecks("pending")],
  ["its PR's checks passed and are being recorded", GAP_COPY.prPassing, prChecks("passing")],
  ["its PR has no checks", GAP_COPY.noCi, prChecks("none")],
  ["its PR wasn't read from GitHub yet", GAP_COPY.prUnread, pr({})],
  ["nothing is known of its PR", GAP_COPY.prUnread, {}],
  ["its PR is opening", GAP_COPY.prOpening, pr({ opening: true })],
  ["it has no PR", GAP_COPY.noPr, pr({ create: true })],
  ["its PR was closed", GAP_COPY.prClosed, pr({ create: true, status: { state: "closed", checks: "none" } })],
  ["the last checks on this computer failed", GAP_COPY.checksFailed, here({ last })],
  [
    "the last checks on this computer passed on other work than was merged",
    GAP_COPY.checksUncounted,
    here({ last: { ...last, passed: true }, uncounted: true }),
  ],
  ["checks run on this computer", GAP_COPY.checksRunning, here({ running: true })],
  ["checks haven't run on this computer", GAP_COPY.checksNotRun, here()],
  [
    "checks can't run on this computer",
    GAP_COPY.checksIdle("its folder is gone"),
    here({ idle: "its folder is gone" }),
  ],
];

type Kind = "story" | "bug";
const KINDS: Kind[] = ["story", "bug"];

/** A story or bug in `status` with a PR and its one criterion proven, without the Verified mark. */
function proven(status = "In Review", type: Kind = "story"): Card {
  const card = {
    ...story("STORY-4", "FEAT-2", { status, type }),
    pr: "https://github.com/o/r/pull/4",
    acs: [{ text: "Opens", done: true, test: "test/a.test.ts" }],
  };
  return recordEvidence(card, provenEvent(1), "system", at(5));
}
const accepted = (type: Kind = "story") => recordAcceptance(proven("Acceptance", type), true, "user", at(6));
const merged = (card: Card) => mergedStory(card, "feature/x", "system", at(7));

const held = (ladder: EvidenceLadder | undefined) => ladder?.steps.filter((s) => s.held).map((s) => s.step);
const sent = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

/** The card and its Work row, as the window has them. */
function seenBy(card: Card, known: Known, project: ProjectConfig = config) {
  const owned = { card, owner: worktree, shownFrom: worktree, path: "x.md" };
  const cards = [feature("FEAT-2"), card];
  const view = normalizeCardView(sent(buildCardView(owned, true, { config: project, cards }, known.here, known.pr)));
  const scan = { cards: cards.map((c) => Object.assign({}, owned, { card: c })), stale: [], problems: [] };
  const row = normalizeWorkList(sent(buildWorkList(scan, project)))
    .epics.flatMap((e) => e.features.flatMap((f) => [...f.stories]))
    .find((s) => s.id === card.id);
  return { view, row };
}

/** The steps the card and its row show as reached, and what the card says of Verified. */
function shown(...asked: Parameters<typeof seenBy>) {
  const { view, row } = seenBy(...asked);
  return {
    card: held(view?.ladder),
    row: held(row?.ladder),
    says: view?.gaps.find((g) => g.step === "verified")?.text,
    unverified: [view?.ladder.unverified, row?.ladder.unverified],
  };
}
const both = (...steps: string[]) => ({ card: steps, row: steps });

describe.each(KINDS)("Verified on a proven %s whose card says Not verified (BUG-140)", (type) => {
  it.each(REASONS)("is empty in review while %s; Proven keeps its tick", (_, says, known) => {
    for (const status of ["In Review", "Acceptance"]) {
      const seen = shown(proven(status, type), known);
      expect(seen).toEqual({ ...both("reported", "proven"), says, unverified: [true, true] });
    }
  });

  it.each(REASONS)("is empty once accepted, before and after the merge, while %s", (_, says, known) => {
    for (const card of [accepted(type), merged(accepted(type))]) {
      expect(shown(card, known)).toMatchObject({ ...both("reported", "proven", "accepted"), says });
    }
  });

  it("is reached once it has the mark, whatever a later read says, and the card says nothing of it", () => {
    for (const status of ["In Review", "Acceptance"]) {
      const card = recordEvidence(proven(status, type), VERIFIED, "system", at(6));
      for (const [, , known] of REASONS) {
        expect(shown(card, known)).toMatchObject({ ...both("reported", "verified", "proven"), says: undefined });
      }
    }
  });

  it.each(["In Progress", "Done", "Cancelled"])("stays as it was where the card doesn't say so: %s", (status) => {
    for (const [, , known] of REASONS) {
      const seen = shown(setStatus(proven("In Review", type), status, "user", at(6)), known);
      expect(seen).toMatchObject({ ...both("reported", "verified", "proven"), says: undefined });
    }
  });
});

describe("Verified on other stories (BUG-140)", () => {
  it("is empty on one marked done anyway, which keeps saying Not verified", () => {
    const card = markedDoneAnyway(merged(accepted()), config, "the PR's checks failed", at(8));
    const seen = shown(card, prChecks("failing", "merged"));
    expect(seen).toMatchObject(both("reported", "proven", "accepted"));
    expect(seen.says).toContain("Not verified: the PR's checks failed.");
  });

  it("isn't mentioned by the steps of one that is only Reported", () => {
    const open = { ...proven("Planned"), history: [], acs: [{ text: "Opens", done: true, test: null }] };
    const started = setStatus(open, "In Progress", "session:a", at(1));
    const card = setStatus(started, "In Review", "session:a", at(2));
    expect(shown(card, prChecks("failing"))).toEqual({
      ...both("reported"),
      says: GAP_COPY.prFailing,
      unverified: [undefined, undefined],
    });
  });

  it("is empty, and the card says why, on a merged one in a project whose only active stage is the last", () => {
    const stages: ProjectConfig["stages"] = [
      { name: "Todo", category: "not-started" },
      { name: "Doing", category: "active" },
      { name: "Done", category: "done" },
    ];
    const card = merged(recordAcceptance(proven("Doing"), true, "user", at(6)));
    expect(shown(card, prChecks("failing", "merged"), { ...config, stages })).toMatchObject({
      ...both("reported", "proven", "accepted"),
      says: GAP_COPY.prFailing,
    });
  });
});

/** The steps, and what the card says and both count of Proven. */
function proof(card: Card) {
  const { view, row } = seenBy(card, {});
  const says = view?.gaps.find((g) => g.step === "proven")?.text;
  return { card: held(view?.ladder), row: held(row?.ladder), says, count: [view?.ladder.proven, row?.ladder.proven] };
}

describe.each(KINDS)("Proven on an accepted %s (BUG-154)", (type) => {
  /** Accepted and Verified, with a criterion for each of `tests`, the first `passed` of them proven. */
  function signedOff(tests: (string | null)[], passed: number): Card {
    let card: Card = {
      ...story("STORY-4", "FEAT-2", { status: "Acceptance", type }),
      pr: "https://github.com/o/r/pull/4",
      acs: tests.map((test, i) => ({ text: `Criterion ${i + 1}`, done: true, test })),
    };
    card = recordEvidence(card, VERIFIED, "system", at(4));
    for (let ac = 1; ac <= passed; ac++) card = recordEvidence(card, provenEvent(ac), "system", at(5));
    return recordAcceptance(card, true, "user", at(6));
  }
  const linked = ["test/a.test.ts", "test/b.test.ts"];
  const lacks = both("reported", "verified", "accepted");

  it.each<[string, (string | null)[], number, string]>([
    ["no linked test has run", linked, 0, "Not proven: 2 not run yet."],
    ["one of its tests hasn't run", linked, 1, "Not proven: 1 not run yet."],
    ["no test is linked", [null, null], 0, "Not proven: 2 with no linked test."],
  ])("is empty while %s, as its card says, and stays so once merged and Done", (_, tests, passed, says) => {
    const card = signedOff(tests, passed);
    const count = { done: passed, total: 2 };
    expect(proof(card)).toMatchObject({ ...lacks, says, count: [count, count] });
    expect(proof(merged(card))).toMatchObject({ ...lacks, count: [count, count] });
    expect(proof(setStatus(merged(card), "Done", "system", at(8)))).toMatchObject({ ...lacks, count: [count, count] });
  });

  it("is reached once every criterion's test passed", () => {
    expect(proof(signedOff(linked, 2))).toMatchObject({
      ...both("reported", "verified", "proven", "accepted"),
      says: undefined,
    });
  });

  it("is reached on one without criteria, of which nothing says that it isn't proven", () => {
    expect(proof(signedOff([], 0))).toMatchObject({
      ...both("reported", "verified", "proven", "accepted"),
      says: undefined,
    });
  });

  it("is empty beside an empty Verified", () => {
    const card = recordEvidence(signedOff(linked, 1), "unverified", "system", at(7));
    expect(shown(card, prChecks("failing"))).toMatchObject({
      ...both("reported", "accepted"),
      says: GAP_COPY.prFailing,
    });
  });
});
