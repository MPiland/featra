/**
 * The UAT run (STORY-94, ADR 0063): pure rules for what the user finds running a feature's scenarios. Each Pass or Fail
 * is written into the scenario on the feature's card, so it travels with the card and a run picks up where it left off.
 * The click that makes every scenario passed also records the user's Accept on the feature, as Approve does; the
 * feature then merges to the base on its own once its checks pass (feature-refresh), or says its checks failed.
 */
import { cardParams } from "./card-view-types.ts";
import { FEATURE_END_MESSAGES } from "./feature-end-copy.ts";
import { featureMergeBlock, withFeatureAccepted, type FeatureMergeFacts } from "./feature-end.ts";
import type { Card } from "./types.ts";
import { scenariosOf, withScenariosSection } from "./uat.ts";
import { allPassed, SCENARIO_RESULTS, type ScenarioResult, type UatMerge } from "./uat-types.ts";
import { isOneOf, isRecord } from "./utils/guards.ts";
import type { FeatureRow, WorkList } from "./work-list-types.ts";

/** A `feature.uatResult` call: which scenario, by its place and title, and what the user found. */
export interface UatResultParams {
  dir: string;
  id: string;
  /** The scenario's place in the run, from 0. */
  scenario: number;
  /** Its title as the run showed it: a guard against scenarios rewritten meanwhile. */
  title: string;
  result: ScenarioResult;
}

/** The `{ dir, id, scenario, title, result }` params of `feature.uatResult`, or null. */
export function uatResultParams(params: unknown): UatResultParams | null {
  const p = cardParams(params);
  if (!p || !isRecord(params)) return null;
  const { scenario, title, result } = params;
  if (typeof scenario !== "number" || !Number.isInteger(scenario) || scenario < 0) return null;
  if (typeof title !== "string" || !title || !isOneOf(SCENARIO_RESULTS, result)) return null;
  return { ...p, scenario, title, result };
}

/**
 * The feature with scenario `index` marked `result`, or null when it has no scenario there by `title`: the scenarios
 * changed since the run showed them. A Fail keeps any note the scenario had; a Pass drops it.
 */
export function withScenarioResult(card: Card, index: number, title: string, result: ScenarioResult): Card | null {
  const scenarios = scenariosOf(card);
  const at = scenarios[index];
  if (at?.title !== title) return null;
  const { note, ...rest } = at;
  const next = { ...rest, result, ...(result === "failed" && note ? { note } : {}) };
  return withScenariosSection(
    card,
    scenarios.map((s, i) => (i === index ? next : s)),
  );
}

/**
 * The feature once the user records `result` on scenario `index` at `at`: when that makes every scenario passed, with
 * their Accept recorded as on any accepted card. Null when the scenarios changed since the run showed them.
 */
export function withUatResult(
  card: Card,
  index: number,
  title: string,
  result: ScenarioResult,
  at: string,
): Card | null {
  const next = withScenarioResult(card, index, title, result);
  if (!next) return null;
  return allPassed(scenariosOf(next)) ? withFeatureAccepted(next, "user", at) : next;
}

/**
 * A merging feature's merge as the server last read it: `failed` when its checks failed, else `merging` with what it
 * waits on now. Unchanged before the first read.
 */
export function uatMergeWith(merge: UatMerge, facts: FeatureMergeFacts | undefined): UatMerge {
  if (merge.state !== "merging" || !facts) return merge;
  const blocked = featureMergeBlock(facts);
  const base = merge.base;
  if (blocked === FEATURE_END_MESSAGES.failed) return { state: "failed", base, reason: blocked };
  return blocked ? { state: "merging", base, reason: blocked } : { state: "merging", base };
}

const rowWith = (row: FeatureRow, factsOf: (id: string) => FeatureMergeFacts | undefined): FeatureRow =>
  row.id && row.uat?.merge ? { ...row, uat: { ...row.uat, merge: uatMergeWith(row.uat.merge, factsOf(row.id)) } } : row;

/** The work list with each merging feature's merge as the server last read its facts (`factsOf`). */
export function withUatChecks(list: WorkList, factsOf: (id: string) => FeatureMergeFacts | undefined): WorkList {
  return { ...list, epics: list.epics.map((e) => ({ ...e, features: e.features.map((f) => rowWith(f, factsOf)) })) };
}
