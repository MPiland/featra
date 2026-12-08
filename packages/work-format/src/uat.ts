/**
 * UAT (FEAT-11, STORY-93, ADR 0062): pure rules over a feature's card. With UAT on, a feature whose stories are all
 * Done or Cancelled waits at UAT instead of going to the merge to main. A Tester session writes its scenarios from the
 * feature's and stories' descriptions and acceptance criteria, and saves them through the Featra MCP's `save_scenarios`
 * into the card's `## Scenarios` section, so they travel with the card. Where it stands is a `uat` event in the card's
 * history: `writing` once the Tester starts, `ready` once the scenarios are saved; `no-tools` or `failed` when no Tester
 * could start, until the user writes the scenarios again.
 */
import { evidenceState } from "./evidence.ts";
import { featureFinishRefusal } from "./feature-end.ts";
import { appendHistory } from "./history.ts";
import { parseId } from "./ids.ts";
import { itemsOf } from "./rollup.ts";
import type { Card, ProjectConfig } from "./types.ts";
import {
  isUatStuck,
  SAVE_SCENARIOS_TOOL,
  TESTER_ROLE,
  UAT_STATUSES,
  type FeatureUat,
  type Scenario,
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
  notStuck: (id: string) => `${id} has a Tester on it, or isn't waiting at UAT.`,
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

/** The scenarios as the card's `## Scenarios` section holds them: plain Markdown a person reads too. */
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
      ].join("\n"),
    )
    .join("\n\n");
}

/** The scenarios in a `## Scenarios` section's text; one missing its title, steps, result or story is left out. */
export function parseScenarios(text: string): Scenario[] {
  const blocks = text.split(/^### /m).slice(1);
  return blocks.flatMap((block): Scenario[] => {
    const [head = "", ...lines] = block.split("\n");
    const title = head.trim();
    const story =
      lines
        .find((l) => l.startsWith(STORY))
        ?.slice(STORY.length)
        .trim() ?? "";
    const expected =
      lines
        .find((l) => l.startsWith(EXPECTED))
        ?.slice(EXPECTED.length)
        .trim() ?? "";
    const steps = lines.flatMap((l) => /^\d+\.\s+(.+)$/.exec(l)?.slice(1, 2) ?? []).map((s) => s.trim());
    return title && story && expected && steps.length > 0 ? [{ title, steps, expected, story }] : [];
  });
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
  const kept = card.extraSections.filter((s) => s.heading !== SCENARIOS_HEADING);
  const written = {
    ...card,
    extraSections: [...kept, { heading: SCENARIOS_HEADING, content: formatScenarios(scenarios) }],
  };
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

/** Whether a Tester should start on the feature now: it waits at UAT and none has started on it yet. */
export const needsTester = (card: Card, cards: readonly Card[], config: ProjectConfig): boolean =>
  atUat(card, cards, config) && uatStatusOf(card) === null;

/** Whether the user may write the feature's scenarios again: it waits at UAT and no Tester could start on it. */
export const canRetryTester = (card: Card, cards: readonly Card[], config: ProjectConfig): boolean =>
  atUat(card, cards, config) && isUatStuck(uatStatusOf(card));

/** The roles New chat offers: the Tester only while the project has UAT on; UAT starts it, and the user may too. */
export const newChatRoles = <R extends { id: string }>(roles: readonly R[], uat: boolean): R[] =>
  roles.filter((r) => uat || r.id !== TESTER_ROLE);

/** The feature's UAT as the card and the UAT view show it, or undefined when it isn't at UAT or no Tester started. */
export function uatOf(card: Card, cards: readonly Card[], config: ProjectConfig): FeatureUat | undefined {
  const status = uatStatusOf(card);
  if (!status || !atUat(card, cards, config)) return undefined;
  const text = card.extraSections.find((s) => s.heading === SCENARIOS_HEADING)?.content ?? "";
  return { status, scenarios: parseScenarios(text) };
}

const criteria = (card: Card) => card.acs.map((ac) => `- ${ac.text}`).join("\n") || "- (none)";
const brief = (card: Card) =>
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
    brief(feature),
    ...stories.map(brief),
  ].join("\n\n");
}
