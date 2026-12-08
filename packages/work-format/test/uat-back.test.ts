/**
 * STORY-95: a failure goes back, run for real: the Fail note, what goes to the Dev Lead and when, where each failure
 * goes (a reopened story, whose merge counts again), the follow-up run's scenario set, and feedback that isn't a
 * failure. Only the card data is built here (fixtures.ts calls work-format's own constructors).
 */
import { describe, expect, it } from "vitest";
import {
  appendHistory,
  evidenceState,
  failuresMessage,
  failuresRouted,
  feedbackMessage,
  feedbackOf,
  followUpPrompt,
  inRun,
  isMerged,
  needsTester,
  parseCard,
  parseMarkAffected,
  parseRouteFailure,
  recordAcceptance,
  recordEvidence,
  reopenedStory,
  runFailed,
  scenariosOf,
  serializeCard,
  testerBrief,
  UAT_BACK_MESSAGES,
  uatOf,
  uatStatusOf,
  withFailureRouted,
  withFeedback,
  withFeedbackRouted,
  withFollowUp,
  withScenarios,
  withSent,
  withUatResult,
  withUatStarted,
  FEEDBACK_MAX,
  FEEDBACK_MESSAGES,
  feedbackRefusal,
  parseRouteFeedback,
  type Card,
  type Scenario,
} from "../src/index.ts";
import { at, config, feature, moves, story } from "./fixtures.ts";

const ID = "FEAT-1";
const on = { ...config, uat: true };
const scenario = (title: string, from: string): Scenario => ({
  title,
  steps: ["Open the app", `Try ${title}`],
  expected: `${title} works`,
  story: from,
});
const A = scenario("Sign in", "STORY-1");
const B = scenario("Sign out", "STORY-1");
const C = scenario("Settings", "STORY-2");
/** A finished, accepted and verified story of FEAT-1. */
const done = (id: string) =>
  recordEvidence(
    recordAcceptance(moves(story(id, ID), [1, "In Progress"], [2, "Done"]), true, "user", at(3)),
    "verified",
    "system",
    at(3),
  );
const ready = () => withScenarios(withUatStarted(feature(ID), at(5)), [A, B, C], "session:chat-1", at(6));
/** Records results in order, as the run's clicks do, with `note` on each Fail. */
const run = (card: Card, ...results: [number, "passed" | "failed", string?][]): Card =>
  results.reduce((c, [i, r, note], n) => {
    const next = withUatResult(c, i, scenariosOf(c)[i]!.title, r, at(10 + n), note);
    if (!next) throw new Error(`refused ${i}`);
    return next;
  }, card);
const must = (c: Card | string): Card => {
  if (typeof c === "string") throw new Error(c);
  return c;
};
/** A failed, B and C passed, and the failure sent to the Dev Lead. */
const sent = () => withSent(run(ready(), [0, "failed", "No home page"], [1, "passed"], [2, "passed"]), at(20));

describe("AC1: Fail asks for a note, and a failed scenario keeps it", () => {
  it("saves the note with the Fail, and the card reads it back", () => {
    const card = parseCard(serializeCard(run(ready(), [0, "failed", "The home  page\nnever shows"])));
    expect(scenariosOf(card)[0]).toEqual({ ...A, result: "failed", note: "The home page never shows" });
  });

  it("keeps the note when a Fail comes again without one, and a Pass drops it", () => {
    const failed = run(ready(), [0, "failed", "No home page"], [0, "failed"]);
    expect(scenariosOf(failed)[0]?.note).toBe("No home page");
    expect(scenariosOf(run(failed, [0, "passed"]))[0]).toEqual({ ...A, result: "passed" });
  });
});

describe("AC2: what goes to the Dev Lead", () => {
  it("is over with failures only once every scenario of the run has a result and one failed", () => {
    expect(runFailed(scenariosOf(run(ready(), [0, "failed", "x"])))).toBe(false);
    expect(runFailed(scenariosOf(run(ready(), [0, "passed"], [1, "passed"], [2, "passed"])))).toBe(false);
    expect(runFailed(scenariosOf(run(ready(), [0, "failed", "x"], [1, "passed"], [2, "passed"])))).toBe(true);
  });

  it("sends every failure with its story and note at once, saying whether the user stopped the run", () => {
    const card = run(ready(), [0, "failed", "No home page"], [1, "failed", "Still signed in"]);
    const message = failuresMessage(card, true);
    expect(message).toContain(`UAT failures for ${ID}`);
    expect(message).toContain("stopped the run at a failure");
    expect(message).toContain('- "Sign in" (from STORY-1): No home page');
    expect(message).toContain('- "Sign out" (from STORY-1): Still signed in');
    expect(message).not.toContain("Settings");
    expect(failuresMessage(card, false)).toContain("finished the run");
  });

  it("records the send as the user's, and the run takes no more results", () => {
    const card = sent();
    expect(uatStatusOf(card)).toBe("sent");
    expect(card.history.at(-1)).toMatchObject({ field: "uat", to: "sent", by: "user" });
  });
});

describe("AC3: the Dev Lead puts each failure somewhere, and the user sees where", () => {
  it("records where a failure went, once, and only after it was sent", () => {
    expect(withFailureRouted(run(ready(), [0, "failed", "x"]), "Sign in", "STORY-1")).toBe(
      UAT_BACK_MESSAGES.notSent(ID),
    );
    const routed = must(withFailureRouted(sent(), "Sign in", "STORY-1"));
    expect(scenariosOf(parseCard(serializeCard(routed)))[0]).toMatchObject({ sentTo: "STORY-1", note: "No home page" });
    expect(withFailureRouted(routed, "Sign in", "BUG-3")).toBe(UAT_BACK_MESSAGES.routedAlready("Sign in", "STORY-1"));
    expect(withFailureRouted(sent(), "Sign out", "STORY-1")).toBe(UAT_BACK_MESSAGES.noFailure("Sign out"));
  });

  it("reopens a finished story: back to New with the failure as a task, its Accept and checks no longer counted", () => {
    const failure = scenariosOf(sent())[0]!;
    const reopened = reopenedStory(done("STORY-1"), failure, config, "session:lead", at(21));
    expect(reopened.status).toBe("New");
    expect(reopened.tasks.at(-1)).toEqual({ text: 'Fix UAT failure "Sign in": No home page', done: false });
    expect(reopened.history).toContainEqual(
      expect.objectContaining({ field: "reopened", from: "Done", to: "Sign in: No home page", by: "session:lead" }),
    );
    expect(evidenceState(reopened)).toMatchObject({ accepted: false, verified: false });
    const again = reopenedStory(reopened, { ...failure, title: "Sign out" }, config, "session:lead", at(22));
    expect(again.status).toBe("New");
    expect(again.tasks).toHaveLength(2);
  });

  it("counts a reopened story's merge only once it merges again (regression)", () => {
    const merged = appendHistory(done("STORY-1"), { at: at(4), field: "merged", from: null, to: "abc", by: "system" });
    expect(isMerged(merged)).toBe(true);
    const reopened = reopenedStory(merged, scenariosOf(sent())[0]!, config, "session:lead", at(21));
    expect(isMerged(reopened)).toBe(false);
    expect(
      isMerged(appendHistory(reopened, { at: at(30), field: "merged", from: null, to: "def", by: "system" })),
    ).toBe(true);
  });

  it("shows the run, with where each failure went, while the story is fixed", () => {
    const card = must(withFailureRouted(sent(), "Sign in", "STORY-1"));
    const reopened = moves(story("STORY-1", ID), [21, "New"]);
    const uat = uatOf(card, [card, reopened, done("STORY-2")], on);
    expect(uat?.status).toBe("sent");
    expect(uat?.scenarios[0]?.sentTo).toBe("STORY-1");
  });

  it("reads the Dev Lead's route_failure: a story, or a bug with its title", () => {
    expect(parseRouteFailure({ feature: "feat-1", scenario: " Sign in ", to: "story-1" })).toEqual({
      ok: true,
      value: { feature: ID, scenario: "Sign in", to: "story", story: "STORY-1" },
    });
    expect(parseRouteFailure({ feature: ID, scenario: "Sign in", to: "bug", title: "Home is blank" })).toEqual({
      ok: true,
      value: { feature: ID, scenario: "Sign in", to: "bug", title: "Home is blank" },
    });
    expect(parseRouteFailure({ feature: ID, scenario: "Sign in", to: "bug" })).toEqual({
      ok: false,
      error: UAT_BACK_MESSAGES.badRoute,
    });
    expect(parseRouteFailure({ feature: "STORY-1", scenario: "Sign in", to: "STORY-1" }).ok).toBe(false);
  });

  it("reads a checked route_failure or route_feedback as itself, since the server checks the MCP's call again", () => {
    for (const raw of [
      { feature: ID, scenario: "Sign in", to: "story-1" },
      { feature: ID, scenario: "Sign in", to: "bug", title: "Home is blank" },
    ]) {
      const once = parseRouteFailure(raw);
      expect(once.ok && parseRouteFailure(once.value)).toEqual(once);
    }
    for (const raw of [
      { feature: ID, feedback: 1, to: "draft", card: "feat-9" },
      { feature: ID, feedback: 2, to: "roadmap" },
    ]) {
      const once = parseRouteFeedback(raw);
      expect(once.ok && parseRouteFeedback(once.value)).toEqual(once);
    }
  });
});

const routed = () => must(withFailureRouted(sent(), "Sign in", "STORY-1"));

describe("AC4: the follow-up run", () => {
  it("starts a Tester only once every failure went somewhere and the fixes are done again", () => {
    const fixed = [done("STORY-1"), done("STORY-2")];
    expect(needsTester(sent(), [sent(), ...fixed], on)).toBe(false);
    expect(failuresRouted(routed())).toBe(true);
    const reopened = moves(story("STORY-1", ID), [21, "New"]);
    expect(needsTester(routed(), [routed(), reopened, done("STORY-2")], on)).toBe(false);
    expect(needsTester(routed(), [routed(), ...fixed], on)).toBe(true);
  });

  it("asks that Tester which passed scenarios the fixes affect, not to write them again", () => {
    const fixed = [done("STORY-1"), done("STORY-2")];
    const brief = testerBrief(routed(), [routed(), ...fixed]);
    expect(brief).toBe(followUpPrompt(routed(), [routed(), ...fixed]));
    expect(brief).toContain("Mark the UAT scenarios affected by the fixes for FEAT-1");
    expect(brief).toContain('- "Sign in" (from STORY-1): No home page (fixed in STORY-1)');
    expect(brief).toContain('- "Sign out" (from STORY-1)');
    expect(brief).toContain("## STORY-1");
    expect(brief).not.toContain("## STORY-2");
    expect(testerBrief(ready(), [ready(), ...fixed])).toContain("Write the user acceptance test scenarios");
  });

  it("holds the failed scenarios and the affected passed ones; the other passed ones keep their results", () => {
    const writing = withUatStarted(routed(), at(30));
    const next = must(withFollowUp(writing, ["Sign out"], "session:tester", at(31)));
    const read = scenariosOf(parseCard(serializeCard(next)));
    expect(read).toEqual([
      { ...A, run: 2 },
      { ...B, run: 2 },
      { ...C, result: "passed" },
    ]);
    expect(inRun(read).map((r) => [r.index, r.scenario.title])).toEqual([
      [0, "Sign in"],
      [1, "Sign out"],
    ]);
    expect(uatStatusOf(next)).toBe("ready");
    expect(next.history.at(-1)).toMatchObject({ field: "uat", from: "writing", to: "ready", by: "session:tester" });
  });

  it("holds the scenarios a stopped run never reached", () => {
    const stopped = withSent(run(ready(), [0, "passed"], [1, "failed", "Still signed in"]), at(20));
    const writing = withUatStarted(must(withFailureRouted(stopped, "Sign out", "STORY-1")), at(30));
    const next = must(withFollowUp(writing, [], "session:tester", at(31)));
    expect(inRun(scenariosOf(next)).map((r) => r.scenario.title)).toEqual(["Sign out", "Settings"]);
  });

  it("refuses a scenario that didn't pass, and a feature not picking its follow-up run", () => {
    const writing = withUatStarted(routed(), at(30));
    expect(withFollowUp(writing, ["Sign in"], "session:tester", at(31))).toBe(UAT_BACK_MESSAGES.notPassed("Sign in"));
    expect(withFollowUp(routed(), [], "session:tester", at(31))).toBe(UAT_BACK_MESSAGES.notFollowUp(ID));
    expect(withFollowUp(withUatStarted(feature(ID), at(5)), [], "session:tester", at(6))).toBe(
      UAT_BACK_MESSAGES.notFollowUp(ID),
    );
  });

  it("takes results only in the run going on, and accepts once every scenario passed", () => {
    const next = must(withFollowUp(withUatStarted(routed(), at(30)), ["Sign out"], "session:tester", at(31)));
    expect(withUatResult(next, 2, "Settings", "failed", at(32))).toBeNull();
    const passed = run(next, [0, "passed"], [1, "passed"]);
    expect(evidenceState(passed).accepted).toBe(true);
  });

  it("reads the Tester's mark_affected", () => {
    expect(parseMarkAffected({ feature: "feat-1", scenarios: ["Sign out"] })).toEqual({
      ok: true,
      value: { feature: ID, scenarios: ["Sign out"] },
    });
    expect(parseMarkAffected({ feature: ID, scenarios: [] }).ok).toBe(true);
    expect(parseMarkAffected({ feature: ID, scenarios: [""] }).ok).toBe(false);
    expect(parseMarkAffected({ feature: ID }).ok).toBe(false);
  });
});

describe("AC5: feedback that isn't a failure", () => {
  it("is kept on the feature's card, numbered, with where the Dev Lead put it", () => {
    const first = withFeedback(ready(), "The button\nis small");
    const second = withFeedback(first.card, "Say hello");
    expect([first.n, second.n]).toEqual([1, 2]);
    const toRoadmap = withFeedbackRouted(second.card, 2, "roadmap");
    const read = parseCard(serializeCard(must(toRoadmap)));
    expect(feedbackOf(read)).toEqual([{ text: "The button is small" }, { text: "Say hello", to: "roadmap" }]);
    expect(withFeedbackRouted(read, 2, "FEAT-9")).toBe(FEEDBACK_MESSAGES.already(2));
    expect(withFeedbackRouted(read, 3, "FEAT-9")).toBe(FEEDBACK_MESSAGES.noSuch(ID, 3));
  });

  it("is told to the Dev Lead with its number, and the feature still merges on its own", () => {
    expect(feedbackMessage(ID, 2, "Say hello")).toContain(`UAT feedback on ${ID} (#2): Say hello`);
    const card = withFeedback(ready(), "Say hello").card;
    const uat = uatOf(card, [card, done("STORY-1"), done("STORY-2")], on);
    expect(uat).toMatchObject({ status: "ready", feedback: [{ text: "Say hello" }] });
    expect(needsTester(card, [card, done("STORY-1"), done("STORY-2")], on)).toBe(false);
  });

  it("is refused with nothing in it, or too long, as a failure's note is", () => {
    expect(feedbackRefusal("  \n ")).toBe(FEEDBACK_MESSAGES.empty);
    expect(feedbackRefusal("x".repeat(FEEDBACK_MAX + 1))).toBe(FEEDBACK_MESSAGES.tooLong);
    expect(feedbackRefusal("Say hello")).toBeNull();
  });

  it("reads the Dev Lead's route_feedback: a draft card's id, or the roadmap", () => {
    expect(parseRouteFeedback({ feature: ID, feedback: 1, to: "draft", card: "feat-9" })).toEqual({
      ok: true,
      value: { feature: ID, feedback: 1, to: "FEAT-9" },
    });
    expect(parseRouteFeedback({ feature: ID, feedback: 2, to: "roadmap" })).toEqual({
      ok: true,
      value: { feature: ID, feedback: 2, to: "roadmap" },
    });
    expect(parseRouteFeedback({ feature: ID, feedback: 0, to: "roadmap" }).ok).toBe(false);
    expect(parseRouteFeedback({ feature: ID, feedback: 1, to: "draft" }).ok).toBe(false);
  });
});
