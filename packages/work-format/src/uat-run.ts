/**
 * The UAT run (STORY-94, ADR 0063): pure rules for what the user finds running a feature's scenarios. Each Pass or Fail
 * is written into the scenario on the feature's card, so it travels with the card and a run picks up where it left off.
 * The click that makes every scenario passed also records the user's Accept on the feature, as Approve does; the
 * feature then merges to the base on its own once its checks pass (feature-refresh), or says its checks failed.
 */
import { readSentAnnotations, type SentAnnotation } from "./annotation-page.ts";
import { cardParams } from "./card-view-types.ts";
import { FEATURE_END_COPY, FEATURE_END_MESSAGES } from "./feature-end-copy.ts";
import { featureMergeBlock, withFeatureAccepted, type FeatureMergeFacts } from "./feature-end.ts";
import type { Card } from "./types.ts";
import { scenariosOf, withScenariosSection } from "./uat.ts";
import {
  allPassed,
  annotationNumbers,
  currentRun,
  runOf,
  SCENARIO_RESULTS,
  type FeatureUat,
  type ScenarioResult,
  type UatMerge,
} from "./uat-types.ts";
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
  /** For a Fail, what went wrong (STORY-95). */
  note?: string;
  /** A Fail that sends the failures so far to the Dev Lead and ends the run there ("Send now and stop", STORY-95). */
  stop?: boolean;
  /** For a Fail, the annotations made in the preview while the scenario was open (STORY-96). */
  annotations?: SentAnnotation[];
}

/**
 * What a `feature.uatResult` says once saved: null, or for the click that sends the failures to the Dev Lead, whether
 * the card recorded them sent (`recorded`), or why they didn't go (`unsent`), the result saved all the same.
 */
export type UatResultAnswer = { recorded: boolean } | { unsent: string } | null;

/** The `{ dir, id, scenario, title, result, note?, stop?, annotations? }` params of `feature.uatResult`, or null. */
export function uatResultParams(params: unknown): UatResultParams | null {
  const p = cardParams(params);
  if (!p || !isRecord(params)) return null;
  const { scenario, title, result, note, stop } = params;
  const annotations = params.annotations === undefined ? [] : readSentAnnotations(params.annotations);
  if (!annotations || (annotations.length > 0 && result !== "failed")) return null;
  if (typeof scenario !== "number" || !Number.isInteger(scenario) || scenario < 0) return null;
  if (typeof title !== "string" || !title || !isOneOf(SCENARIO_RESULTS, result)) return null;
  if ((note !== undefined && typeof note !== "string") || (stop !== undefined && typeof stop !== "boolean"))
    return null;
  return {
    ...p,
    scenario,
    title,
    result,
    ...(note !== undefined ? { note } : {}),
    ...(stop ? { stop } : {}),
    ...(annotations.length ? { annotations } : {}),
  };
}

/**
 * The feature with scenario `index` marked `result`, or null when it has no scenario there by `title`: the scenarios
 * changed since the run showed them. A Fail takes the `note` given (STORY-95), else keeps any the scenario had, and
 * adds the numbers of the annotations `numbered` to those it had (STORY-96); a Pass drops both.
 */
export function withScenarioResult(
  card: Card,
  index: number,
  title: string,
  result: ScenarioResult,
  given?: string,
  numbered: readonly number[] = [],
): Card | null {
  const scenarios = scenariosOf(card);
  const at = scenarios[index];
  // Only the run going on takes results (STORY-95): the rest of the scenarios keep theirs.
  if (at?.title !== title || runOf(at) !== currentRun(scenarios)) return null;
  const { note: had, annotations: shown = [], ...rest } = at;
  const note = given?.replace(/\s+/g, " ").trim() || had;
  const annotations = annotationNumbers([...shown, ...numbered]);
  const failed = result === "failed";
  const next = {
    ...rest,
    result,
    ...(failed && note ? { note } : {}),
    ...(failed && annotations.length ? { annotations } : {}),
  };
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
  note?: string,
  numbered: readonly number[] = [],
): Card | null {
  const next = withScenarioResult(card, index, title, result, note, numbered);
  if (!next) return null;
  return allPassed(scenariosOf(next)) ? withFeatureAccepted(next, "user", at) : next;
}

/** What the server last read of a feature's merge after UAT, which its card doesn't keep. */
export interface UatMergeRead {
  /** What the merge waits on. */
  facts?: FeatureMergeFacts;
  /** It merged, and what stays to do: its branch is still checked out, so its card there still says In Progress. */
  merged?: string;
  /** Why the last try to merge it failed. */
  error?: string;
}

/**
 * A merging feature's merge as the server last read it: `merged` once it merged, saying what stays to do; `failed`
 * when its checks failed; else `merging` with what it waits on now, or why the last try failed. Unchanged before the
 * first read.
 */
export function uatMergeWith(merge: UatMerge, read: UatMergeRead | undefined): UatMerge {
  const base = merge.base;
  if (merge.state === "merging" && read?.merged) return { state: "merged", base, reason: read.merged };
  if (merge.state !== "merging" || !read) return merge;
  const blocked = read.facts ? featureMergeBlock(read.facts) : null;
  if (blocked === FEATURE_END_MESSAGES.failed) return { state: "failed", base, reason: blocked };
  // Its base got it by hand: only the user's click finishes it (BUG-139).
  const click = read.facts?.byHand ? FEATURE_END_MESSAGES.onBase(base, FEATURE_END_COPY.merge(base)) : null;
  const reason = read.error ?? blocked ?? click;
  return reason ? { state: "merging", base, reason } : { state: "merging", base };
}

/** `uat` with its merge as the server last read it (`read`). */
export const uatWithRead = <T extends { uat?: FeatureUat }>(of: T, read: UatMergeRead | undefined): T =>
  of.uat?.merge ? { ...of, uat: { ...of.uat, merge: uatMergeWith(of.uat.merge, read) } } : of;

/** The work list with each merging feature's merge as the server last read it (`readOf`). */
export function withUatChecks(list: WorkList, readOf: (id: string) => UatMergeRead | undefined): WorkList {
  const rowWith = (row: FeatureRow) => (row.id ? uatWithRead(row, readOf(row.id)) : row);
  return { ...list, epics: list.epics.map((e) => ({ ...e, features: e.features.map(rowWith) })) };
}
