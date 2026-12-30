/**
 * UAT (FEAT-11, STORY-93, ADR 0062): pure rules over a feature's card. With UAT on, a feature whose stories are all
 * Done or Cancelled waits at UAT instead of going to the merge to main. A Tester session writes its scenarios from the
 * feature's and stories' descriptions and acceptance criteria, and saves them through the Featra MCP's `save_scenarios`
 * into the card's `## Scenarios` section, so they travel with the card. Where it stands is a `uat` event in the card's
 * history: `writing` once the Tester starts, `ready` once the scenarios are saved; `no-tools` or `failed` when no Tester
 * could start, until the user writes the scenarios again.
 */
import { evidenceState } from "./evidence.ts";
import { acceptedFeature, broughtBack, featureFinishRefusal } from "./feature-end.ts";
import { appendHistory } from "./history.ts";
import { parseId } from "./ids.ts";
import { itemsOf } from "./rollup.ts";
import { feedbackOf } from "./uat-feedback.ts";
import type { Card, ProjectConfig } from "./types.ts";
import {
  allPassed,
  annotationNumbers,
  isUatStuck,
  runFailures,
  SAVE_SCENARIOS_TOOL,
  SCENARIO_RESULTS,
  TESTER_ROLE,
  UAT_STATUSES,
  type FeatureUat,
  type Scenario,
  type UatMerge,
  type UatStatus,
  type UatStuck,
} from "./uat-types.ts";
import { isOneOf, isRecord } from "./utils/guards.ts";

export const SCENARIOS_HEADING = "Scenarios";
/** The most scenarios one save takes, the most steps one has, and the longest line in one. */
export const SCENARIO_LIMITS = { scenarios: 50, steps: 20, text: 500 } as const;

export const UAT_MESSAGES = {
  badFeature: "Give the feature's id, such as FEAT-9, as `feature`.",
  none: "Give at least one scenario as `scenarios`.",
  tooMany: `Save at most ${SCENARIO_LIMITS.scenarios} scenarios.`,
  bad: (n: number) =>
    `Scenario ${n} needs a \`title\`, \`steps\` (1 to ${SCENARIO_LIMITS.steps}), an \`expected\` result and the ` +
    `\`story\` it comes from, each one line of at most ${SCENARIO_LIMITS.text} characters.`,
  notStory: (story: string, feature: string) => `${story} isn't a story of ${feature}.`,
  notWaiting: (id: string) => `${id} isn't waiting at UAT.`,
  notTester: "Only the feature's Tester saves its scenarios.",
  noSave: "Saving scenarios isn't available here.",
  noResult: "Saving UAT results isn't available here.",
  notStuck: (id: string) => `${id} has a Tester on it, or isn't waiting at UAT.`,
  changed: "The scenarios changed. Open the run again.",
  /** A Fail's annotations are numbered for the run's one failures message, so no two failures share a number. */
  annotationsTaken: "Another failure in this run has these annotation numbers. Annotate again, then fail it.",
  saved: (id: string, n: number) => `Saved ${n} ${n === 1 ? "scenario" : "scenarios"} for ${id}. It is ready to test.`,
} as const;

/** One line: whitespace runs, line breaks too, become one space. */
const oneLine = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
const fits = (s: string) => s.length > 0 && s.length <= SCENARIO_LIMITS.text;

function scenarioOf(raw: unknown): Scenario | null {
  if (!isRecord(raw) || !Array.isArray(raw.steps)) return null;
  const title = oneLine(raw.title);
  const expected = oneLine(raw.expected);
  const story = oneLine(raw.story).toUpperCase();
  const steps = raw.steps.map(oneLine);
  if (![title, expected, ...steps].every(fits) || !parseId(story)) return null;
  if (steps.length === 0 || steps.length > SCENARIO_LIMITS.steps) return null;
  return { title, steps, expected, story };
}

/** A `save_scenarios` call: the feature and its scenarios. */
export interface ScenariosInput {
  feature: string;
  scenarios: Scenario[];
}

/** A `save_scenarios` call's input, or what to fix. */
export function parseScenariosInput(
  input: unknown,
): { ok: true; value: ScenariosInput } | { ok: false; error: string } {
  const raw = isRecord(input) ? input : {};
  const feature = oneLine(raw.feature).toUpperCase();
  if (parseId(feature)?.prefix !== "FEAT") return { ok: false, error: UAT_MESSAGES.badFeature };
  const list = Array.isArray(raw.scenarios) ? raw.scenarios : [];
  if (list.length === 0) return { ok: false, error: UAT_MESSAGES.none };
  if (list.length > SCENARIO_LIMITS.scenarios) return { ok: false, error: UAT_MESSAGES.tooMany };
  const scenarios: Scenario[] = [];
  for (const [i, item] of list.entries()) {
    const s = scenarioOf(item);
    if (!s) return { ok: false, error: UAT_MESSAGES.bad(i + 1) };
    scenarios.push(s);
  }
  return { ok: true, value: { feature, scenarios } };
}

const STORY = "Story: ";
const EXPECTED = "Expected: ";
const RESULT = "Result: ";
const NOTE = "Note: ";
const RUN = "Run: ";
const SENT_TO = "Sent to: ";
const ANNOTATIONS = "Annotations: ";

/**
 * The scenarios as the card's `## Scenarios` section holds them: plain Markdown a person reads too. A scenario the user
 * ran says what they found (`Result:`), and for a failure what went wrong (`Note:`) and the numbers of the annotations
 * that went with it (`Annotations:`, STORY-96).
 */
export function formatScenarios(scenarios: readonly Scenario[]): string {
  return scenarios
    .map((s) =>
      [
        `### ${s.title}`,
        `${STORY}${s.story}`,
        "",
        ...s.steps.map((step, i) => `${i + 1}. ${step}`),
        "",
        `${EXPECTED}${s.expected}`,
        ...(s.result ? [`${RESULT}${s.result}`] : []),
        ...(s.note ? [`${NOTE}${oneLine(s.note)}`] : []),
        ...(s.run && s.run > 1 ? [`${RUN}${s.run}`] : []),
        ...(s.sentTo ? [`${SENT_TO}${s.sentTo}`] : []),
        ...(s.annotations?.length ? [`${ANNOTATIONS}${s.annotations.join(", ")}`] : []),
      ].join("\n"),
    )
    .join("\n\n");
}

/** The rest of the first of `lines` that starts with `label`, trimmed; empty when none does. */
const field = (lines: readonly string[], label: string) =>
  lines
    .find((l) => l.startsWith(label))
    ?.slice(label.length)
    .trim() ?? "";

/** The scenarios in a `## Scenarios` section's text; one missing its title, steps, result or story is left out. */
export function parseScenarios(text: string): Scenario[] {
  const blocks = text.split(/^### /m).slice(1);
  return blocks.flatMap((block): Scenario[] => {
    const [head = "", ...lines] = block.split("\n");
    const title = head.trim();
    const story = field(lines, STORY);
    const expected = field(lines, EXPECTED);
    const result = field(lines, RESULT);
    const note = field(lines, NOTE);
    const run = Number(field(lines, RUN));
    const sentTo = field(lines, SENT_TO);
    const annotations = annotationNumbers(field(lines, ANNOTATIONS).split(",").filter(Boolean).map(Number));
    const steps = lines.flatMap((l) => /^\d+\.\s+(.+)$/.exec(l)?.slice(1, 2) ?? []).map((s) => s.trim());
    if (!title || !story || !expected || steps.length === 0) return [];
    return [
      {
        title,
        steps,
        expected,
        story,
        ...(isOneOf(SCENARIO_RESULTS, result) ? { result } : {}),
        ...(note ? { note } : {}),
        ...(Number.isInteger(run) && run > 1 ? { run } : {}),
        ...(sentTo ? { sentTo } : {}),
        ...(annotations.length ? { annotations } : {}),
      },
    ];
  });
}

/** The feature's scenarios, as its card's `## Scenarios` section has them. */
export const scenariosOf = (card: Pick<Card, "extraSections">): Scenario[] =>
  parseScenarios(card.extraSections.find((s) => s.heading === SCENARIOS_HEADING)?.content ?? "");

/** The feature with `scenarios` as its scenarios section, replacing the one before; nothing else changes. */
export function withScenariosSection(card: Card, scenarios: readonly Scenario[]): Card {
  const kept = card.extraSections.filter((s) => s.heading !== SCENARIOS_HEADING);
  return { ...card, extraSections: [...kept, { heading: SCENARIOS_HEADING, content: formatScenarios(scenarios) }] };
}

/** Where the feature stands at UAT by its history: the last `uat` event's state, or null before the Tester starts. */
export function uatStatusOf(card: Pick<Card, "history">): UatStatus | null {
  const to = card.history.findLast((e) => e.field === "uat")?.to;
  return isOneOf(UAT_STATUSES, to) ? to : null;
}

/** The feature at UAT status `to` from `at`, by the system: `writing` once its Tester starts, or why none could. */
export const withUatStatus = (card: Card, to: "writing" | UatStuck, at: string): Card =>
  appendHistory(card, { at, field: "uat", from: uatStatusOf(card), to, by: "system" });

/** The feature with the Tester started on it at `at`: a `writing` event in its history, by the system. */
export const withUatStarted = (card: Card, at: string): Card => withUatStatus(card, "writing", at);

/** The feature with `scenarios` as its scenarios, replacing any before, and `ready` in its history by `by`. */
export function withScenarios(card: Card, scenarios: readonly Scenario[], by: string, at: string): Card {
  const written = withScenariosSection(card, scenarios);
  return appendHistory(written, { at, field: "uat", from: uatStatusOf(card), to: "ready", by });
}

/** Whether the feature waits at UAT: UAT is on, it is in progress and not accepted, and every story under it is finished. */
export function atUat(card: Card, cards: readonly Card[], config: ProjectConfig): boolean {
  return (
    config.uat &&
    card.type === "feature" &&
    card.status === "active" &&
    !evidenceState(card).accepted &&
    featureFinishRefusal(card, card.id, cards, config) === null
  );
}

/**
 * Whether the Dev Lead put every failure sent to it somewhere (STORY-95): the run's failures went, and each has the card
 * it went to. Once those cards are done again, a Tester picks the follow-up run.
 */
export const failuresRouted = (card: Card): boolean =>
  uatStatusOf(card) === "sent" && runFailures(scenariosOf(card)).every((s) => s.sentTo !== undefined);

/**
 * Whether a Tester should start on the feature now: it waits at UAT, and none has started on it yet, or its failures
 * went back and were fixed, so the follow-up run needs picking (STORY-95).
 */
export const needsTester = (card: Card, cards: readonly Card[], config: ProjectConfig): boolean =>
  atUat(card, cards, config) && (uatStatusOf(card) === null || failuresRouted(card));

/** Whether the user may write the feature's scenarios again: it waits at UAT and no Tester could start on it. */
export const canRetryTester = (card: Card, cards: readonly Card[], config: ProjectConfig): boolean =>
  atUat(card, cards, config) && isUatStuck(uatStatusOf(card));

/** The roles New chat offers: the Tester only while the project has UAT on; UAT starts it, and the user may too. */
export const newChatRoles = <R extends { id: string }>(roles: readonly R[], uat: boolean): R[] =>
  roles.filter((r) => uat || r.id !== TESTER_ROLE);

/**
 * Whether the user accepted the feature by passing every one of its scenarios, and it is still in progress: it merges to
 * the base on its own once nothing stops it (STORY-94). Not one the user brought back after a revert (BUG-124).
 */
export const uatMerges = (card: Card): boolean =>
  acceptedFeature(card) && !broughtBack(card) && allPassed(scenariosOf(card));

/** The merge of a feature whose every scenario passed, as its card says it: merging, or merged; else undefined. */
export function uatMergeOf(card: Card, scenarios: readonly Scenario[], base: string): UatMerge | undefined {
  if (card.type !== "feature" || !evidenceState(card).accepted || !allPassed(scenarios)) return undefined;
  if (card.status === "active") return broughtBack(card) ? undefined : { state: "merging", base };
  const merged = card.status === "done" && card.history.some((e) => e.field === "merged");
  return merged ? { state: "merged", base } : undefined;
}

/**
 * The feature's UAT as the card and the UAT view show it: waiting at UAT once a Tester started, or passed and merging
 * or merged (STORY-94). Undefined otherwise, and whenever the project has UAT off.
 */
export function uatOf(card: Card, cards: readonly Card[], config: ProjectConfig): FeatureUat | undefined {
  const status = uatStatusOf(card);
  if (!status || !config.uat) return undefined;
  const scenarios = scenariosOf(card);
  const feedback = feedbackOf(card);
  const shown = { status, scenarios, ...(feedback.length ? { feedback } : {}) };
  // Its failures went back (STORY-95): the run says where each went while the stories under it are fixed.
  if (atUat(card, cards, config) || (status === "sent" && card.status === "active")) return shown;
  const merge = uatMergeOf(card, scenarios, config.baseBranch);
  return merge ? { ...shown, merge } : undefined;
}

const criteria = (card: Card) => card.acs.map((ac) => `- ${ac.text}`).join("\n") || "- (none)";
/** A card as a Tester reads it: its title, description and acceptance criteria. */
export const cardBrief = (card: Card): string =>
  `## ${card.id}: ${card.title}\n\n${card.description.trim() || "(No description.)"}\n\nAcceptance criteria:\n${criteria(card)}`;

/**
 * What the Tester is sent first: the feature and its finished stories as the user wrote them, never the code, and how
 * to save what it writes.
 */
export function testerPrompt(feature: Card, cards: readonly Card[]): string {
  const stories = itemsOf(feature.id, cards).filter((c) => c.type === "story");
  return [
    `Write the user acceptance test scenarios for ${feature.id}, ${feature.title}.`,
    "Work only from the descriptions and acceptance criteria below, not from the code: the scenarios check what the " +
      "user was promised. Cover every acceptance criterion with at least one scenario. Each scenario has a short " +
      "title, the steps the user takes in the product, the result they should see, and the story it comes from.",
    `Save them with ${SAVE_SCENARIOS_TOOL}, giving \`feature\` as ${feature.id}. Saving again replaces them.`,
    cardBrief(feature),
    ...stories.map(cardBrief),
  ].join("\n\n");
}
