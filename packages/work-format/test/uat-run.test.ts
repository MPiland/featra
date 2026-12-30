/**
 * STORY-94: the UAT run's rules, run for real: the result store on the feature's card, the all-passed rule that accepts
 * the feature, where a run picks up, and how its merge reads. Only the card data is built here (fixtures.ts calls
 * work-format's own constructors).
 */
import { describe, expect, it } from "vitest";
import {
  allPassed,
  buildWorkList,
  doneFeature,
  evidenceState,
  FEATURE_END_MESSAGES,
  featureApprovalOf,
  MAIN,
  nextScenario,
  normalizeFeatureUat,
  normalizeWorkList,
  parseCard,
  resumeAt,
  scenariosOf,
  serializeCard,
  UAT_COPY,
  uatLabel,
  uatMerges,
  withBroughtBack,
  uatMergeWith,
  uatOf,
  uatProgress,
  uatResultParams,
  withScenarioResult,
  withScenarios,
  withUatChecks,
  withUatResult,
  withUatStarted,
  type Card,
  type FeatureMergeFacts,
  type Scenario,
} from "../src/index.ts";
import { at, config, feature, moves, story } from "./fixtures.ts";

const ID = "FEAT-1";
const on = { ...config, uat: true };
const done = (id: string) => moves(story(id, ID), [1, "In Progress"], [2, "Done"]);
const owned = (card: Card) => ({ card, owner: MAIN, shownFrom: MAIN, path: `${card.id}.md` });
const scenario = (title: string): Scenario => ({
  title,
  steps: ["Open the app", `Try ${title}`],
  expected: `${title} works`,
  story: "STORY-1",
});
/** Scenarios S0, S1, … with these results. */
const withResults = (...r: (Scenario["result"] | undefined)[]): Scenario[] =>
  r.map((result, i) => Object.assign(scenario(`S${i}`), { result }));
const ONE = scenario("Sign in");
const TWO = scenario("Sign out");
/** FEAT-1 at UAT with its two scenarios ready to run. */
const ready = () => withScenarios(withUatStarted(feature(ID), at(5)), [ONE, TWO], "session:chat-1", at(6));
const cardsOf = (card: Card) => [card, done("STORY-1")];
/** Records results in order, as the run's clicks do; throws when one is refused. */
const run = (card: Card, ...results: [number, "passed" | "failed"][]): Card =>
  results.reduce((c, [i, r], n) => {
    const next = withUatResult(c, i, scenariosOf(c)[i]!.title, r, at(10 + n));
    if (!next) throw new Error(`refused ${i}`);
    return next;
  }, card);
const FACTS: FeatureMergeFacts = {
  base: "main",
  branch: "feature/1",
  behind: false,
  conflicts: false,
  pr: "open",
  remoteAhead: false,
  baseBusy: false,
  checks: "passed",
};

describe("the result store (AC2)", () => {
  it("saves each Pass or Fail in the scenario on the card, and a restart reads it back", () => {
    const card = run(ready(), [0, "passed"], [1, "failed"]);
    const read = parseCard(serializeCard(card));
    expect(scenariosOf(read)).toEqual([
      { ...ONE, result: "passed" },
      { ...TWO, result: "failed" },
    ]);
    expect(card.extraSections.find((s) => s.heading === "Scenarios")?.content).toContain(
      "Expected: Sign in works\nResult: passed",
    );
  });

  it("keeps a failed scenario's note for STORY-95, and drops it once the scenario passes", () => {
    const noted = withScenarios(withUatStarted(feature(ID), at(5)), [{ ...ONE, note: "It hangs" }, TWO], "s", at(6));
    const failed = withScenarioResult(noted, 0, ONE.title, "failed")!;
    expect(scenariosOf(parseCard(serializeCard(failed)))[0]).toEqual({ ...ONE, result: "failed", note: "It hangs" });
    const passed = withScenarioResult(failed, 0, ONE.title, "passed")!;
    expect(scenariosOf(passed)[0]).toEqual({ ...ONE, result: "passed" });
  });

  it("changes a result when the user clicks the other one, with nothing in the history", () => {
    const card = ready();
    const twice = run(card, [0, "failed"], [0, "passed"]);
    expect(scenariosOf(twice)[0]?.result).toBe("passed");
    expect(twice.history).toEqual(card.history);
  });

  it("refuses a result for a scenario that isn't there any more, by place and title", () => {
    expect(withUatResult(ready(), 0, "Sign out", "passed", at(9))).toBeNull();
    expect(withUatResult(ready(), 5, "Sign in", "passed", at(9))).toBeNull();
  });

  it("drops the results when the Tester writes the scenarios again", () => {
    const rewritten = withScenarios(run(ready(), [0, "passed"]), [ONE, TWO], "session:chat-1", at(20));
    expect(scenariosOf(rewritten).map((s) => s.result)).toEqual([undefined, undefined]);
  });

  it("reads the run's params, and refuses malformed ones", () => {
    const p = { dir: "/p", id: ID, scenario: 1, title: "Sign out", result: "failed" };
    expect(uatResultParams(p)).toEqual(p);
    expect(uatResultParams({ ...p, scenario: -1 })).toBeNull();
    expect(uatResultParams({ ...p, scenario: 1.5 })).toBeNull();
    expect(uatResultParams({ ...p, title: "" })).toBeNull();
    expect(uatResultParams({ ...p, result: "skipped" })).toBeNull();
    expect(uatResultParams({ ...p, dir: "" })).toBeNull();
  });

  it("reads results and notes from the socket, dropping what is malformed", () => {
    const raw = {
      status: "ready",
      scenarios: [
        { ...ONE, result: "passed", note: "fine" },
        { ...TWO, result: "maybe" },
      ],
    };
    expect(normalizeFeatureUat(raw)).toEqual({
      status: "ready",
      scenarios: [{ ...ONE, result: "passed", note: "fine" }, TWO],
    });
    expect(normalizeFeatureUat({ ...raw, merge: { state: "merging", base: "main" } })?.merge).toEqual({
      state: "merging",
      base: "main",
    });
    expect(normalizeFeatureUat({ ...raw, merge: { state: "lost", base: "main" } })?.merge).toBeUndefined();
  });
});

describe("the run's progress and where it picks up (AC1, AC3)", () => {
  it("counts what passed and failed", () => {
    const card = run(ready(), [1, "failed"]);
    expect(uatProgress(scenariosOf(card))).toEqual({ passed: 0, failed: 1, total: 2 });
    expect(UAT_COPY.progress(4, 7)).toBe("4 of 7 passed");
  });

  it("picks up at the first scenario not run, else the first that failed, else the first", () => {
    expect(resumeAt(withResults(undefined, undefined))).toBe(0);
    expect(resumeAt(withResults("passed", undefined, "failed"))).toBe(1);
    expect(resumeAt(withResults("passed", "failed", "failed"))).toBe(1);
    expect(resumeAt(withResults("passed", "passed"))).toBe(0);
    expect(resumeAt([])).toBe(0);
  });

  it("goes on to the next scenario not run, from the top again, else stays", () => {
    expect(nextScenario(withResults("passed", undefined, undefined), 0)).toBe(1);
    expect(nextScenario(withResults(undefined, "passed", "failed"), 2)).toBe(0);
    expect(nextScenario(withResults("passed", "passed"), 1)).toBe(1);
  });
});

describe("the all-passed rule (AC4)", () => {
  it("accepts the feature by the user on the click that makes every scenario passed, once", () => {
    const one = run(ready(), [0, "passed"]);
    expect(evidenceState(one).accepted).toBe(false);
    const all = run(one, [1, "passed"]);
    expect(evidenceState(all).accepted).toBe(true);
    expect(all.history.at(-1)).toMatchObject({ by: "user", at: at(10) });
    expect(allPassed(scenariosOf(all))).toBe(true);
    expect(uatMerges(all)).toBe(true);
  });

  it("doesn't merge a feature by itself that the user brought back after main reverted it (BUG-124)", () => {
    const all = run(ready(), [0, "passed"], [1, "passed"]);
    const back = parseCard(serializeCard(withBroughtBack(all, "0123abc", at(12))), "FEAT-1.md");
    expect(back.history.at(-1)).toMatchObject({ field: "reverted", from: "0123abc", by: "user" });
    expect(evidenceState(back).accepted).toBe(true);
    expect(uatMerges(back)).toBe(false);
    expect(uatOf(back, cardsOf(back), on)?.merge).toBeUndefined();
  });

  it("doesn't accept while any scenario failed or wasn't run, nor with none", () => {
    expect(evidenceState(run(ready(), [0, "passed"], [1, "failed"])).accepted).toBe(false);
    expect(allPassed([])).toBe(false);
    expect(allPassed([ONE])).toBe(false);
  });

  it("then shows the feature as passed and merging, no longer at UAT, and Approve goes on to its merge", () => {
    const all = run(ready(), [0, "passed"], [1, "passed"]);
    const cards = cardsOf(all);
    const uat = uatOf(all, cards, on);
    expect(uat?.merge).toEqual({ state: "merging", base: "main" });
    expect(uatLabel(uat!)).toBe("Passed, merging");
    expect(featureApprovalOf(all, cards, on, { mergeable: false, blocked: FEATURE_END_MESSAGES.failed })).toMatchObject(
      { step: "merge", reason: FEATURE_END_MESSAGES.failed },
    );
  });

  it("shows it merged once the merge made it Done, and nothing once UAT is off", () => {
    const all = run(ready(), [0, "passed"], [1, "passed"]);
    const merged = doneFeature(all, "feature/1", "main", null, "system", at(30));
    expect(uatOf(merged, cardsOf(merged), on)?.merge).toEqual({ state: "merged", base: "main" });
    expect(uatOf(merged, cardsOf(merged), config)).toBeUndefined();
    expect(uatOf(run(ready(), [0, "passed"]), cardsOf(ready()), on)?.merge).toBeUndefined();
  });
});

describe("the merge after UAT (AC4, AC5)", () => {
  it("says its checks failed when CI fails, else what the merge waits on", () => {
    const merging = { state: "merging" as const, base: "main" };
    expect(uatMergeWith(merging, undefined)).toEqual(merging);
    expect(uatMergeWith(merging, { facts: { ...FACTS, checks: "failed" } })).toEqual({
      state: "failed",
      base: "main",
      reason: FEATURE_END_MESSAGES.failed,
    });
    expect(uatMergeWith(merging, { facts: { ...FACTS, checks: "running" } })).toEqual({
      ...merging,
      reason: FEATURE_END_MESSAGES.running,
    });
    expect(uatMergeWith(merging, { facts: FACTS })).toEqual(merging);
    // A conflict comes before the checks: it isn't a failed check, and the merge still waits.
    expect(uatMergeWith(merging, { facts: { ...FACTS, conflicts: true, checks: "failed" } }).state).toBe("merging");
    const merged = { state: "merged" as const, base: "main" };
    expect(uatMergeWith(merged, { facts: { ...FACTS, checks: "failed" } })).toEqual(merged);
  });

  it("says it merged, with what stays to do, while its card still says In Progress", () => {
    const merging = { state: "merging" as const, base: "main" };
    const note = "feature/1 is still open in the project. Switch the project to main.";
    expect(uatMergeWith(merging, { merged: note })).toEqual({ state: "merged", base: "main", reason: note });
    expect(uatMergeWith(merging, { merged: note, facts: { ...FACTS, checks: "failed" } }).state).toBe("merged");
  });

  it("says why the last try to merge failed while it still waits, but checks that failed come first", () => {
    const merging = { state: "merging" as const, base: "main" };
    const error = "Required reviews are missing.";
    expect(uatMergeWith(merging, { facts: FACTS, error })).toEqual({ ...merging, reason: error });
    expect(uatMergeWith(merging, { error })).toEqual({ ...merging, reason: error });
    expect(uatMergeWith(merging, { facts: { ...FACTS, checks: "failed" }, error }).state).toBe("failed");
  });

  // BUG-139: Featra never finishes it by itself, so it says which click does.
  it("says that it waits for the user's click when someone brought it to the base by hand", () => {
    const merging = { state: "merging" as const, base: "main" };
    expect(uatMergeWith(merging, { facts: { ...FACTS, pr: "landed", byHand: true } })).toEqual({
      ...merging,
      reason:
        "main already has its commits. Check that its work is still there, then click Merge to main to mark it Done.",
    });
  });

  it("puts the merge as last read on the Work list's row", () => {
    const all = run(ready(), [0, "passed"], [1, "passed"]);
    const raw = buildWorkList({ cards: cardsOf(all).map(owned), stale: [], problems: [] }, on);
    const failed = withUatChecks(raw, (id) => (id === ID ? { facts: { ...FACTS, checks: "failed" } } : undefined));
    const list = normalizeWorkList(JSON.parse(JSON.stringify(failed)));
    const row = list.epics.flatMap((e) => e.features).find((f) => f.id === ID);
    expect(row?.uat?.merge).toEqual({ state: "failed", base: "main", reason: FEATURE_END_MESSAGES.failed });
    expect(uatLabel(row!.uat!)).toBe("Checks failed");
  });
});
