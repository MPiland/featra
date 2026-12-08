/**
 * UAT (FEAT-11, STORY-93, ADR 0062): the shapes and words the client shares with the server, without the card parser.
 * A finished feature in a project with UAT on waits at UAT: a Tester session writes its scenarios, then the user runs
 * them. Each scenario names the story it comes from.
 */
import { isOneOf, isRecord } from "./utils/guards.ts";

/** The Tester's role id: the one role whose chat may save a feature's scenarios. */
export const TESTER_ROLE = "tester";
/** The Featra MCP tool the Tester saves scenarios with. */
export const SAVE_SCENARIOS_TOOL = "save_scenarios";

/**
 * Where a feature stands at UAT: its scenarios are being written, or they are saved and ready to run; or no Tester could
 * start, because the project's agents get no Featra tools to save with (`no-tools`) or the start failed (`failed`).
 */
export const UAT_STATUSES = ["writing", "ready", "no-tools", "failed"] as const;
export type UatStatus = (typeof UAT_STATUSES)[number];
/** The statuses where no Tester is writing: the user writes the scenarios again once the cause is fixed. */
export const UAT_STUCK = ["no-tools", "failed"] as const satisfies readonly UatStatus[];
export type UatStuck = (typeof UAT_STUCK)[number];
export const isUatStuck = (status: unknown): status is UatStuck => isOneOf(UAT_STUCK, status);

/** One scenario the user runs: what it checks, the steps, what they should see, and the story it proves. */
export interface Scenario {
  title: string;
  steps: string[];
  expected: string;
  story: string;
}

/** A feature at UAT as the card and the UAT view show it. */
export interface FeatureUat {
  status: UatStatus;
  scenarios: Scenario[];
}

export const UAT_COPY = {
  view: "UAT",
  status: {
    writing: "Writing scenarios",
    ready: "Ready to test",
    "no-tools": "Featra MCP is off",
    failed: "Tester didn't start",
  } satisfies Record<UatStatus, string>,
  /** What to do about a stuck status, said beside it. */
  stuck: {
    "no-tools": "Turn on the Featra MCP, with knowledge access other than Read only, to write scenarios.",
    failed: "Check the provider's setup, then write the scenarios again.",
  } satisfies Record<UatStuck, string>,
  retry: "Write scenarios again",
  noProject: "No project is open.",
  openRun: "Open run",
  openCard: "Open card",
  empty: "No features are waiting for UAT.",
  noScenarios: "The Tester is writing the scenarios.",
  steps: "Steps",
  expected: "Expected",
  from: (story: string) => `From ${story}`,
  count: (n: number) => `${n} ${n === 1 ? "scenario" : "scenarios"}`,
  inboxReady: (id: string) => `${id} is ready to test`,
  setting: "User acceptance testing",
  settingHint: "A finished feature waits for you to test it before it merges.",
} as const;

const line = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

export function normalizeScenario(raw: unknown): Scenario | null {
  if (!isRecord(raw) || !line(raw.title) || !line(raw.expected) || !line(raw.story)) return null;
  const steps = Array.isArray(raw.steps) ? raw.steps.filter(line) : [];
  if (steps.length === 0) return null;
  return { title: raw.title, steps, expected: raw.expected, story: raw.story };
}

/** A feature's UAT read from the socket, or undefined when it has none. */
export function normalizeFeatureUat(raw: unknown): FeatureUat | undefined {
  if (!isRecord(raw) || !isOneOf(UAT_STATUSES, raw.status)) return undefined;
  const list = Array.isArray(raw.scenarios) ? raw.scenarios : [];
  return {
    status: raw.status,
    scenarios: list.map(normalizeScenario).filter((s): s is Scenario => s !== null),
  };
}
