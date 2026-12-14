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
 * Once a run's failures go to the Dev Lead it is `sent` (STORY-95), until a Tester picks the follow-up run.
 */
export const UAT_STATUSES = ["writing", "ready", "no-tools", "failed", "sent"] as const;
export type UatStatus = (typeof UAT_STATUSES)[number];
/** The statuses where no Tester is writing: the user writes the scenarios again once the cause is fixed. */
export const UAT_STUCK = ["no-tools", "failed"] as const satisfies readonly UatStatus[];
export type UatStuck = (typeof UAT_STUCK)[number];
export const isUatStuck = (status: unknown): status is UatStuck => isOneOf(UAT_STUCK, status);

/** What the user found running a scenario (STORY-94): it passed, or it failed. */
export const SCENARIO_RESULTS = ["passed", "failed"] as const;
export type ScenarioResult = (typeof SCENARIO_RESULTS)[number];

/**
 * One scenario the user runs: what it checks, the steps, what they should see, and the story it proves. Once run, what
 * the user found (`result`), and for a failure what they say went wrong (`note`, STORY-95's). STORY-95's follow-up
 * runs: the `run` it is in (absent for the first), and where the Dev Lead sent its failure (`sentTo`, a card id).
 * STORY-96: the numbers of the annotations made in the preview that went with its failure (`annotations`).
 */
export interface Scenario {
  title: string;
  steps: string[];
  expected: string;
  story: string;
  result?: ScenarioResult;
  note?: string;
  run?: number;
  sentTo?: string;
  annotations?: number[];
}

/** One piece of feedback the user left during a run that isn't a failure (STORY-95), and where the Dev Lead put it. */
export interface UatFeedback {
  text: string;
  /** A draft card's id, or `roadmap`; absent until the Dev Lead says. */
  to?: string;
}

/** Where feedback goes when it isn't a draft card. */
export const ROADMAP = "roadmap";

/**
 * A feature whose every scenario passed (STORY-94): the user accepted it, and it merges to the base on its own once
 * nothing stops it (`merging`, with why it waits); its checks failed, so it isn't merged (`failed`); or it is `merged`.
 */
export const UAT_MERGE_STATES = ["merging", "failed", "merged"] as const;
export type UatMergeState = (typeof UAT_MERGE_STATES)[number];
export interface UatMerge {
  state: UatMergeState;
  /** The branch it merges into. */
  base: string;
  /** What the merge waits on now, as Merge to main says it; absent when nothing is known yet. */
  reason?: string;
}

/** A feature at UAT as the card and the UAT view show it; with `merge` once every scenario passed. */
export interface FeatureUat {
  status: UatStatus;
  scenarios: Scenario[];
  merge?: UatMerge;
  /** The feedback left during its runs (STORY-95); absent when there is none. */
  feedback?: UatFeedback[];
}

/** The run a scenario is in: its `run`, or the first. */
export const runOf = (s: Pick<Scenario, "run">): number => s.run ?? 1;

/** The run going on: the latest any scenario is in. */
export const currentRun = (scenarios: readonly Scenario[]): number => Math.max(1, ...scenarios.map(runOf));

/** The scenarios of the run going on, each with its place among all of them (what the server names it by). */
export function inRun(scenarios: readonly Scenario[]): { scenario: Scenario; index: number }[] {
  const run = currentRun(scenarios);
  return scenarios.flatMap((scenario, index) => (runOf(scenario) === run ? [{ scenario, index }] : []));
}

/** The failures of the run going on, which go to the Dev Lead (STORY-95). */
export const runFailures = (scenarios: readonly Scenario[]): Scenario[] =>
  inRun(scenarios).flatMap(({ scenario }) => (scenario.result === "failed" ? [scenario] : []));

/**
 * The highest annotation number the run going on gave its failures (STORY-96): a Fail's annotations number on past it,
 * so the run's failures message names each one once.
 */
export const highestAnnotation = (scenarios: readonly Scenario[]): number =>
  Math.max(0, ...inRun(scenarios).flatMap(({ scenario }) => scenario.annotations ?? []));

/** Annotation numbers as a scenario keeps them: whole numbers from 1, each once, in order. */
export const annotationNumbers = (raw: unknown): number[] =>
  Array.isArray(raw)
    ? [...new Set(raw.filter((n): n is number => Number.isInteger(n) && n > 0))].toSorted((a, b) => a - b)
    : [];

/** The run's failures the Dev Lead hasn't put anywhere yet. */
export const unrouted = (scenarios: readonly Scenario[]): Scenario[] => runFailures(scenarios).filter((s) => !s.sentTo);

/** How the run going on stands, as `uatProgress` counts it, and which run it is. */
export function runProgress(scenarios: readonly Scenario[]): ReturnType<typeof uatProgress> & { run: number } {
  return { ...uatProgress(inRun(scenarios).map(({ scenario }) => scenario)), run: currentRun(scenarios) };
}

/** Whether the run going on is over with failures: every scenario in it has a result, and one failed. */
export function runFailed(scenarios: readonly Scenario[]): boolean {
  const run = inRun(scenarios).map(({ scenario }) => scenario);
  return run.every((s) => s.result !== undefined) && run.some((s) => s.result === "failed");
}

/** How a run stands: the scenarios passed, those failed, and how many there are. */
export function uatProgress(scenarios: readonly Scenario[]): { passed: number; failed: number; total: number } {
  const passed = scenarios.filter((s) => s.result === "passed").length;
  const failed = scenarios.filter((s) => s.result === "failed").length;
  return { passed, failed, total: scenarios.length };
}

/** Whether every scenario passed: what accepts the feature. None passes nothing. */
export const allPassed = (scenarios: readonly Scenario[]): boolean =>
  scenarios.length > 0 && scenarios.every((s) => s.result === "passed");

/** Where a run picks up: the first scenario not run yet, else the first that failed, else the first. */
export function resumeAt(scenarios: readonly Scenario[]): number {
  const open = scenarios.findIndex((s) => s.result === undefined);
  if (open >= 0) return open;
  return Math.max(
    0,
    scenarios.findIndex((s) => s.result === "failed"),
  );
}

/** The scenario a run goes on to once scenario `from` has a result: the next one not run yet, from the top again; else `from`. */
export function nextScenario(scenarios: readonly Scenario[], from: number): number {
  const open = (i: number) => i !== from && scenarios[i]?.result === undefined;
  const after = scenarios.findIndex((_, i) => i > from && open(i));
  if (after >= 0) return after;
  const before = scenarios.findIndex((_, i) => open(i));
  return before >= 0 ? before : from;
}

export const UAT_COPY = {
  view: "UAT",
  status: {
    writing: "Writing scenarios",
    ready: "Ready to test",
    "no-tools": "Featra MCP is off",
    failed: "Tester didn't start",
    sent: "Failures sent to the Dev Lead",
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
  /** A Tester whose start git refused to record (BUG-66), and starting it again. */
  inboxStalled: (id: string) => `The Tester couldn't start on ${id}`,
  stalledWhy: "Git didn't save it, so the Tester didn't start.",
  gitSaid: "Git's reason",
  noReason: "Git gave no reason.",
  tryAgain: "Try again",
  tryAgainLabel: (id: string) => `Try again to start the Tester on ${id}`,
  setting: "User acceptance testing",
  settingHint: "A finished feature waits for you to test it before it merges.",
  // The run (STORY-94).
  scenarios: "Scenarios",
  pass: "Pass",
  fail: "Fail",
  result: { passed: "Passed", failed: "Failed" } satisfies Record<ScenarioResult, string>,
  notRun: "Not run",
  progress: (passed: number, total: number) => `${passed} of ${total} passed`,
  failedCount: (n: number) => `${n} failed`,
  mergeStatus: {
    merging: "Passed, merging",
    failed: "Checks failed",
    merged: "Merged",
  } satisfies Record<UatMergeState, string>,
  merge: {
    merging: (base: string) => `Accepted. It merges to ${base} once its checks pass.`,
    failed: (base: string) => `Its checks failed, so it isn't merged to ${base}.`,
    merged: (base: string) => `Accepted and merged to ${base}.`,
  } satisfies Record<UatMergeState, (base: string) => string>,
  // A failure goes back (STORY-95).
  note: "What went wrong?",
  noteNeeded: "Say what went wrong.",
  cancel: "Cancel",
  sendNow: "Send now and stop",
  send: "Send to the Dev Lead",
  unsent: "The run is over. Send its failures to the Dev Lead.",
  sent: "The failures went to the Dev Lead.",
  unsentLabel: "Failures to send",
  unsentWhy: (why: string) => `They weren't sent: ${why}`,
  unrecorded: "The Dev Lead has them, but the card didn't record it. Send records it.",
  sendAgain: "Send again",
  sendAgainHint: "If the Dev Lead stopped before saying where some went, send those again.",
  waiting: "Waiting for the Dev Lead",
  sentTo: (id: string) => `Sent to ${id}`,
  run: (n: number) => `Run ${n}`,
  feedback: "Feedback",
  feedbackHint: "Something to change that isn't a failure",
  sendFeedback: "Send feedback",
  /** Annotations a Fail or feedback took and couldn't send: they go with the next try. */
  held: (n: number) => (n === 1 ? "1 annotation to send" : `${n} annotations to send`),
  feedbackSent: "Sent to the Dev Lead.",
  feedbackUnrecorded: "The Dev Lead has it, but the card didn't keep it. It's kept with your next feedback.",
  feedbackTo: (to: string) => (to === ROADMAP ? "Added to the roadmap" : `Drafted as ${to}`),
} as const;

const line = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

export function normalizeScenario(raw: unknown): Scenario | null {
  if (!isRecord(raw) || !line(raw.title) || !line(raw.expected) || !line(raw.story)) return null;
  const steps = Array.isArray(raw.steps) ? raw.steps.filter(line) : [];
  if (steps.length === 0) return null;
  return {
    title: raw.title,
    steps,
    expected: raw.expected,
    story: raw.story,
    ...(isOneOf(SCENARIO_RESULTS, raw.result) ? { result: raw.result } : {}),
    ...(line(raw.note) ? { note: raw.note } : {}),
    ...(typeof raw.run === "number" && Number.isInteger(raw.run) && raw.run > 1 ? { run: raw.run } : {}),
    ...(line(raw.sentTo) ? { sentTo: raw.sentTo } : {}),
    ...(annotationNumbers(raw.annotations).length ? { annotations: annotationNumbers(raw.annotations) } : {}),
  };
}

function normalizeFeedback(raw: unknown): { feedback?: UatFeedback[] } {
  if (!Array.isArray(raw)) return {};
  const feedback = raw.flatMap((f): UatFeedback[] =>
    isRecord(f) && line(f.text) ? [{ text: f.text, ...(line(f.to) ? { to: f.to } : {}) }] : [],
  );
  return feedback.length ? { feedback } : {};
}

function normalizeMerge(raw: unknown): { merge?: UatMerge } {
  if (!isRecord(raw) || !isOneOf(UAT_MERGE_STATES, raw.state) || !line(raw.base)) return {};
  return { merge: { state: raw.state, base: raw.base, ...(line(raw.reason) ? { reason: raw.reason } : {}) } };
}

/** A feature's UAT read from the socket, or undefined when it has none. */
export function normalizeFeatureUat(raw: unknown): FeatureUat | undefined {
  if (!isRecord(raw) || !isOneOf(UAT_STATUSES, raw.status)) return undefined;
  const list = Array.isArray(raw.scenarios) ? raw.scenarios : [];
  return {
    status: raw.status,
    scenarios: list.map(normalizeScenario).filter((s): s is Scenario => s !== null),
    ...normalizeMerge(raw.merge),
    ...normalizeFeedback(raw.feedback),
  };
}

/** What the UAT list and the card say of where a feature stands: its merge once every scenario passed, else its status. */
export const uatLabel = (uat: FeatureUat): string =>
  uat.merge ? UAT_COPY.mergeStatus[uat.merge.state] : UAT_COPY.status[uat.status];
