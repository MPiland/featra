/**
 * A failure goes back (STORY-95, ADR 0064): pure rules for what happens to a UAT run's failures. When the run is over
 * with failures, or the user stops it at one ("Send now and stop"), they go to the feature's Dev Lead in one message and
 * the feature's UAT is `sent`. The Dev Lead puts each one somewhere through the Featra MCP's `route_failure`: it reopens
 * the story the failure belongs to, back to the first stage with the note as a task, or files a bug under the feature.
 * The scenario records where it went (`sentTo`). Once the fixes are done and accepted, the feature waits at UAT again
 * and a Tester picks the follow-up run with `mark_affected`: the failed scenarios and any not run, and the passed ones
 * the fixes affect, run again; the other passed ones keep their results.
 */
import { BUG_DESCRIPTION_MAX, BUG_TITLE_MAX, type BugReport } from "./bug-copy.ts";
import { stageCategory } from "./config.ts";
import { evidenceState, UNVERIFIED } from "./evidence.ts";
import { appendHistory, recordAcceptance, recordEvidence, setPr, setStatus } from "./history.ts";
import { parseId } from "./ids.ts";
import { CANCELLED, type Card, type ProjectConfig } from "./types.ts";
import { cardBrief, scenariosOf, testerPrompt, uatStatusOf, UAT_MESSAGES, withScenariosSection } from "./uat.ts";
import { currentRun, inRun, runFailures, runOf, unrouted, type Scenario } from "./uat-types.ts";
import { isRecord } from "./utils/guards.ts";

/** The Featra MCP tool the Dev Lead puts a failure somewhere with. */
export const ROUTE_FAILURE_TOOL = "route_failure";
/** The Featra MCP tool the Tester picks the follow-up run with. */
export const MARK_AFFECTED_TOOL = "mark_affected";
/** `route_failure`'s `to` for a failure that fits no story. */
export const BUG_ROUTE = "bug";

export const UAT_BACK_MESSAGES = {
  sentAlready: (id: string) => `${id}'s failures went to the Dev Lead. The run waits for the fixes.`,
  notReady: (id: string) => `${id}'s run isn't ready. Wait for the Tester to pick its scenarios.`,
  nothingToSend: (id: string) => `${id}'s run has no failures to send.`,
  stopOnFail: "Only a failure stops the run.",
  notSent: (id: string) => `${id}'s failures haven't gone to the Dev Lead.`,
  badRoute:
    "Give the feature's id as `feature`, the failed scenario's title as `scenario`, and `to` as the id of the story " +
    "it belongs to, such as STORY-12, or as `bug` when it fits no story, with the bug's `title`.",
  noFailure: (title: string) => `No failure in the run is titled "${title}".`,
  routedAlready: (title: string, to: string) => `"${title}" already went to ${to}.`,
  routing: (title: string) => `"${title}" is being put somewhere already.`,
  noBugs: "Filing bugs isn't available here.",
  cancelled: (story: string) => `${story} is cancelled. File a bug instead.`,
  inWork: (story: string) => `${story} is being worked on its own branch. Message its session instead.`,
  routed: (title: string, to: string) => `"${title}" went to ${to}. The user sees it in the run.`,
  reopened: (story: string) => `${story} is reopened with the note as a task. Start it as usual.`,
  badAffected:
    "Give the feature's id as `feature`, and the titles of the passed scenarios the fixes affect as `scenarios`: " +
    "an empty list when they affect none.",
  notPassed: (title: string) => `"${title}" isn't a passed scenario.`,
  notFollowUp: (id: string) => `${id} isn't waiting for its follow-up run.`,
  followUp: (id: string, n: number) => `${id}'s follow-up run holds ${n} ${n === 1 ? "scenario" : "scenarios"}.`,
  noResave: (id: string) => `${id}'s scenarios were run. Pick the follow-up run with ${MARK_AFFECTED_TOOL}.`,
} as const;

/** Whether any of the feature's scenarios was run: a Tester then picks a follow-up run rather than writing them. */
export const hasRun = (scenarios: readonly Scenario[]): boolean => scenarios.some((s) => s.result !== undefined);

/** The feature with its run's failures sent to the Dev Lead at `at`, by the user. */
export const withSent = (card: Card, at: string): Card =>
  appendHistory(card, { at, field: "uat", from: uatStatusOf(card), to: "sent", by: "user" });

/** A failure as its message lists it, with the numbers of the annotations that went with it (STORY-96). */
const quote = (s: Scenario) =>
  `- "${s.title}" (from ${s.story})${s.note ? `: ${s.note}` : ""}` +
  (s.annotations?.length
    ? ` (${s.annotations.length === 1 ? "annotation" : "annotations"} ${s.annotations.join(", ")})`
    : "");

/** Why the run takes no Pass or Fail now, or null when it does: only while it is `ready` (STORY-95 review). */
export function resultRefusal(card: Card): string | null {
  const status = uatStatusOf(card);
  if (status === "sent") return UAT_BACK_MESSAGES.sentAlready(card.id);
  return status === "ready" ? null : UAT_BACK_MESSAGES.notReady(card.id);
}

/**
 * Why the run's failures can't go to the Dev Lead now, or null when they can: once the run has any, and again once
 * they went while some aren't put anywhere and the Dev Lead's chat isn't `working` on them (its turn ended or died).
 */
export function sendRefusal(card: Card, working: boolean): string | null {
  const status = uatStatusOf(card);
  const scenarios = scenariosOf(card);
  if (status === "sent")
    return working || unrouted(scenarios).length === 0 ? UAT_BACK_MESSAGES.sentAlready(card.id) : null;
  if (status !== "ready") return UAT_BACK_MESSAGES.notReady(card.id);
  return runFailures(scenarios).length === 0 ? UAT_BACK_MESSAGES.nothingToSend(card.id) : null;
}

/**
 * What the feature's Dev Lead is sent with the run's failures not put anywhere yet; `stopped` when the user ended the
 * run at one.
 */
export function failuresMessage(feature: Card, stopped: boolean): string {
  const failures = unrouted(scenariosOf(feature));
  return [
    `UAT failures for ${feature.id}, ${feature.title}: the user ${stopped ? "stopped the run at a failure" : "finished the run"}.`,
    failures.map(quote).join("\n"),
    `Put each one somewhere with ${ROUTE_FAILURE_TOOL}, giving \`feature\` as ${feature.id} and the scenario's title ` +
      "as `scenario`. Give `to` as the story it belongs to: it is reopened with the note as a task. When it fits no " +
      `story, give \`to\` as ${BUG_ROUTE} and a \`title\`: a bug is filed under the feature. Then start the fixes as usual.`,
  ].join("\n\n");
}

/** The failure titled `title` in the run that went to the Dev Lead and isn't put anywhere yet, or why not. */
export function failureToRoute(card: Card, title: string): Scenario | string {
  if (uatStatusOf(card) !== "sent") return UAT_BACK_MESSAGES.notSent(card.id);
  const failure = runFailures(scenariosOf(card)).find((s) => s.title === title);
  if (!failure) return UAT_BACK_MESSAGES.noFailure(title);
  return failure.sentTo ? UAT_BACK_MESSAGES.routedAlready(title, failure.sentTo) : failure;
}

/** The feature with the run's failure titled `title` recorded as gone `to` a card, or why not. */
export function withFailureRouted(card: Card, title: string, to: string): Card | string {
  const failure = failureToRoute(card, title);
  if (typeof failure === "string") return failure;
  const scenarios = scenariosOf(card);
  const at = inRun(scenarios).find(({ scenario: s }) => s.title === title && s.result === "failed");
  return at
    ? withScenariosSection(card, scenarios.with(at.index, { ...failure, sentTo: to }))
    : UAT_BACK_MESSAGES.noFailure(title);
}

/** Why `story` can't take a failure of feature `feature`, or null when it can. */
export function reopenRefusal(story: Card | undefined, id: string, feature: string): string | null {
  if (story?.type !== "story" || story.parent !== feature) return UAT_MESSAGES.notStory(id, feature);
  return story.status === CANCELLED ? UAT_BACK_MESSAGES.cancelled(id) : null;
}

/** The bug a failure that fits no story is filed as, titled `title`, under the feature. */
export function failureBug(failure: Scenario, title: string): BugReport {
  const steps = failure.steps.map((s, i) => `${i + 1}. ${s}`).join("\n");
  const description = [
    `UAT scenario "${failure.title}" failed${failure.note ? `: ${failure.note}` : "."}`,
    `Steps:\n${steps}`,
    `Expected: ${failure.expected}`,
  ].join("\n\n");
  return { title: title.slice(0, BUG_TITLE_MAX), description: description.slice(0, BUG_DESCRIPTION_MAX), cause: null };
}

/** The task a reopened story gets for a failure. */
export const failureTask = (s: Scenario): string => `Fix UAT failure "${s.title}"${s.note ? `: ${s.note}` : ""}`;

/**
 * The story with failure `failure` sent back to it by `by` at `at`: a `reopened` event saying why, and the failure as a
 * task. A finished story goes back to the first stage, its Accept withdrawn and its checks no longer counted, so it is
 * built, checked and accepted again under a PR of its own; one already reopened only gets the task.
 */
export function reopenedStory(story: Card, failure: Scenario, config: ProjectConfig, by: string, at: string): Card {
  const why = `${failure.title}${failure.note ? `: ${failure.note}` : ""}`;
  let next = appendHistory(story, { at, field: "reopened", from: story.status, to: why, by });
  next = { ...next, tasks: [...next.tasks, { text: failureTask(failure), done: false }] };
  if (stageCategory(story.status, config) !== "done") return next;
  const { accepted, verified } = evidenceState(story);
  if (accepted) next = recordAcceptance(next, false, by, at);
  if (verified) next = recordEvidence(next, UNVERIFIED, by, at);
  // Its PR merged and its branch went into the feature's: the fixes are started again and open a PR of their own.
  next = { ...setPr(next, null, by, at), branch: null };
  const first = config.stages.find((s) => s.category === "not-started")?.name ?? story.status;
  return setStatus(next, first, by, at);
}

/** What the Tester of a follow-up run is sent first: what failed, what fixed it, and the passed scenarios to judge. */
export function followUpPrompt(feature: Card, cards: readonly Card[]): string {
  const scenarios = scenariosOf(feature);
  const failures = runFailures(scenarios);
  const fixed = new Set(failures.flatMap((s) => (s.sentTo ? [s.sentTo] : [])));
  const passed = scenarios.filter((s) => s.result === "passed");
  return [
    `Mark the UAT scenarios affected by the fixes for ${feature.id}, ${feature.title}.`,
    "The user's run failed the scenarios below, and the cards after them fixed those failures. The failed scenarios, " +
      "and any not run, run again. Say which passed scenarios the fixes may have changed, so they run again too: " +
      `call ${MARK_AFFECTED_TOOL} with \`feature\` as ${feature.id} and their titles as \`scenarios\`, an empty list ` +
      "when the fixes affect none. The other passed scenarios keep their results.",
    `Failed:\n${failures.map((s) => `${quote(s)}${s.sentTo ? ` (fixed in ${s.sentTo})` : ""}`).join("\n")}`,
    `Passed:\n${passed.map((s) => `- "${s.title}" (from ${s.story})`).join("\n") || "- (none)"}`,
    ...cards.filter((c) => fixed.has(c.id)).map(cardBrief),
  ].join("\n\n");
}

/** What a Tester starting on the feature is sent: the follow-up run's question once it was run, else the first. */
export const testerBrief = (feature: Card, cards: readonly Card[]): string =>
  hasRun(scenariosOf(feature)) ? followUpPrompt(feature, cards) : testerPrompt(feature, cards);

/**
 * The feature with its follow-up run picked by `by` at `at`, or why not: every scenario that didn't pass, and the passed
 * ones titled in `affected`, go into the next run without a result; the others keep theirs. It is `ready` again.
 */
export function withFollowUp(card: Card, affected: readonly string[], by: string, at: string): Card | string {
  const scenarios = scenariosOf(card);
  if (uatStatusOf(card) !== "writing" || !hasRun(scenarios)) return UAT_BACK_MESSAGES.notFollowUp(card.id);
  const passed = new Set(scenarios.filter((s) => s.result === "passed").map((s) => s.title));
  const stray = affected.find((t) => !passed.has(t));
  if (stray !== undefined) return UAT_BACK_MESSAGES.notPassed(stray);
  const run = currentRun(scenarios) + 1;
  const again = (s: Scenario) => s.result !== "passed" || affected.includes(s.title);
  const next = scenarios.map((s) =>
    again(s) ? { title: s.title, steps: s.steps, expected: s.expected, story: s.story, run } : s,
  );
  const written = withScenariosSection(card, next);
  return appendHistory(written, { at, field: "uat", from: "writing", to: "ready", by });
}

/** The number of scenarios a follow-up run holds. */
export const followUpSize = (card: Card): number => {
  const scenarios = scenariosOf(card);
  const run = currentRun(scenarios);
  return scenarios.filter((s) => runOf(s) === run).length;
};

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
const text = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** A `route_failure` call: the feature, the failed scenario by title, and the story it goes to, or a bug's title. */
export type RouteFailureInput =
  | { feature: string; scenario: string; to: "story"; story: string }
  | { feature: string; scenario: string; to: "bug"; title: string };

/** A `route_failure` call's input, or what to fix. */
export function parseRouteFailure(input: unknown): Parsed<RouteFailureInput> {
  const raw = isRecord(input) ? input : {};
  const feature = text(raw.feature).toUpperCase();
  const scenario = text(raw.scenario);
  const to = text(raw.to);
  const bad = { ok: false, error: UAT_BACK_MESSAGES.badRoute } as const;
  if (parseId(feature)?.prefix !== "FEAT" || !scenario) return bad;
  if (to === BUG_ROUTE) {
    const title = text(raw.title);
    return title ? { ok: true, value: { feature, scenario, to: "bug", title } } : bad;
  }
  // A parsed input (`to: "story"`) parses to itself: the MCP checks a call, and the server checks it again.
  const story = (to === "story" ? text(raw.story) : to).toUpperCase();
  return parseId(story) ? { ok: true, value: { feature, scenario, to: "story", story } } : bad;
}

/** A `mark_affected` call: the feature and the passed scenarios the fixes affect, by title. */
export interface MarkAffectedInput {
  feature: string;
  scenarios: string[];
}

/** A `mark_affected` call's input, or what to fix. */
export function parseMarkAffected(input: unknown): Parsed<MarkAffectedInput> {
  const raw = isRecord(input) ? input : {};
  const feature = text(raw.feature).toUpperCase();
  const list = raw.scenarios;
  if (parseId(feature)?.prefix !== "FEAT" || !Array.isArray(list) || !list.every((t) => text(t))) {
    return { ok: false, error: UAT_BACK_MESSAGES.badAffected };
  }
  return { ok: true, value: { feature, scenarios: list.map(text) } };
}
