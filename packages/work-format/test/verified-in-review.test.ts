/**
 * BUG-140: Verified is empty on a story or bug whenever its card says "Not verified", for every reason it can say, and
 * the card and its Work row agree. Every case is asked of both, as the window has them.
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

/** The steps the card and its row show as reached, and what the card says of Verified. */
function shown(card: Card, known: Known, project: ProjectConfig = config) {
  const owned = { card, owner: worktree, shownFrom: worktree, path: "x.md" };
  const cards = [feature("FEAT-2"), card];
  const view = normalizeCardView(sent(buildCardView(owned, true, { config: project, cards }, known.here, known.pr)));
  const scan = { cards: cards.map((c) => Object.assign({}, owned, { card: c })), stale: [], problems: [] };
  const row = normalizeWorkList(sent(buildWorkList(scan, project)))
    .epics.flatMap((e) => e.features.flatMap((f) => [...f.stories]))
    .find((s) => s.id === card.id);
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
