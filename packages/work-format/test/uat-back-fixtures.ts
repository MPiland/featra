/**
 * The cards STORY-95's work-format tests share: FEAT-1 with three scenarios from two stories, run as the run's clicks
 * record results, and its failures sent. Built with work-format's own constructors (fixtures.ts).
 */
import {
  recordAcceptance,
  recordEvidence,
  scenariosOf,
  withScenarios,
  withSent,
  withUatResult,
  withUatStarted,
  type Card,
  type Scenario,
} from "../src/index.ts";
import { at, config, feature, moves, story } from "./fixtures.ts";

export const ID = "FEAT-1";
export const on = { ...config, uat: true };
const scenario = (title: string, from: string): Scenario => ({
  title,
  steps: ["Open the app", `Try ${title}`],
  expected: `${title} works`,
  story: from,
});
export const A = scenario("Sign in", "STORY-1");
export const B = scenario("Sign out", "STORY-1");
export const C = scenario("Settings", "STORY-2");
/** A finished, accepted and verified story of FEAT-1. */
export const done = (id: string) =>
  recordEvidence(
    recordAcceptance(moves(story(id, ID), [1, "In Progress"], [2, "Done"]), true, "user", at(3)),
    "verified",
    "system",
    at(3),
  );
export const ready = () => withScenarios(withUatStarted(feature(ID), at(5)), [A, B, C], "session:chat-1", at(6));
/** Records results in order, as the run's clicks do, with `note` on each Fail. */
export const run = (card: Card, ...results: [number, "passed" | "failed", string?][]): Card =>
  results.reduce((c, [i, r, note], n) => {
    const next = withUatResult(c, i, scenariosOf(c)[i]!.title, r, at(10 + n), note);
    if (!next) throw new Error(`refused ${i}`);
    return next;
  }, card);
export const must = (c: Card | string): Card => {
  if (typeof c === "string") throw new Error(c);
  return c;
};
/** A failed, B and C passed, and the failure sent to the Dev Lead. */
export const sent = () => withSent(run(ready(), [0, "failed", "No home page"], [1, "passed"], [2, "passed"]), at(20));
