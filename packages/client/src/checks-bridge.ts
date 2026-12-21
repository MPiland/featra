/**
 * The checks bridge (STORY-56): Settings > Project > Workflow > Checks reads where checks run and the two commands from
 * the local server, and writes the user's confirmed values through it. The server writes only the project's config.
 */
import { errorMessage } from "@featra/work-format/guards";
import { normalizeChecksView, type ChecksPatch, type ChecksView } from "@featra/work-format/checks";
import { noProof, serverProof, type ProofSettingsBridge } from "./proof-bridge.ts";
import type { ServerClient } from "./server-client.ts";

export type { ChecksPatch, ChecksView };

/** The checks, and the project's proof (STORY-25), which Project settings show beside them. */
export interface ChecksBridge extends ProofSettingsBridge {
  /** Where checks run for the project, its two commands and the commands proposed to it. */
  load: (dir: string) => Promise<ChecksView>;
  /** Saves the user's confirmed values; answers with the section as it is after, or why not (`error`). */
  set: (dir: string, patch: ChecksPatch) => Promise<ChecksView>;
}

const failed = (error: string): ChecksView => ({ ...normalizeChecksView(null), error });

const read = (call: Promise<unknown>) => call.then(normalizeChecksView, (err: unknown) => failed(errorMessage(err)));

/**
 * One `checks.load` per folder at a time: the Workflow page's sections that show the checks ask together, and share
 * the server's answer rather than each waiting on its own (BUG-29).
 */
function sharedLoad(load: (dir: string) => Promise<ChecksView>) {
  const running = new Map<string, Promise<ChecksView>>();
  return (dir: string) => {
    const now = running.get(dir) ?? load(dir).finally(() => running.delete(dir));
    running.set(dir, now);
    return now;
  };
}

/** The bridge's checks methods over the server client. */
export function serverChecks(server: ServerClient): ChecksBridge {
  return {
    ...serverProof(server),
    load: sharedLoad((dir) => read(server.call("checks.load", { dir }))),
    set: (dir, patch) => read(server.call("checks.set", { dir, patch })),
  };
}

/** A browser tab has no folders, so no checks. */
export function noChecks(error: string): ChecksBridge {
  return { ...noProof(error), load: async () => failed(error), set: async () => failed(error) };
}

export const CHECKS_PAGE_COPY = {
  title: "Checks",
  intro: "Checks prove a story's work. They run where you choose.",
  where: "Where checks run",
  ci: "CI",
  local: "This computer",
  command: "Check command",
  commandHint: "Runs in the story's folder. For example: pnpm test",
  testCommand: "Linked test command",
  testHint:
    "Runs a criterion's linked tests, once per file. Use {file}, {namePattern} (or {name} for one test) and {report}: the runner must write a JUnit report there, or nothing is proven. Tests under e2e aren't run.",
  reportArtifact: "CI test report",
  reportArtifactHint:
    "The artifact CI uploads with a JUnit XML report, for example test-report or test-report-*. When checks run in CI, its passed tests prove their criteria. Off until set.",
  reportFiles: "Report files",
  reportFilesHint: "A path or glob inside the artifact. Leave empty to read every .xml file.",
  changed: "Changed in the project's config",
  confirm: "Confirm",
  proposed: (source: string) => (source === "dev-lead" ? "Proposed by the Dev Lead" : "Found in package.json"),
  use: "Use this",
  loading: "Loading…",
} as const;

/** Project settings' Pull requests section (STORY-11). */
export const PRS_PAGE_COPY = {
  title: "Pull requests",
  open: "Open story PRs automatically",
  openHint: "When a story moves to review, Featra opens its PR to merge into the feature.",
  openFeature: "Open feature PRs automatically",
  openFeatureHint: "When you accept a feature, Featra opens its PR to merge into main.",
  minutes: "Refresh open PRs every",
  minutesHint: "Minutes, from 1 to 60. Open PRs are also read when Featra regains focus.",
  minutesInvalid: "Use whole minutes from 1 to 60.",
  loading: "Loading…",
} as const;
