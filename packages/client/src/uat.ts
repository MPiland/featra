/**
 * The UAT run's bridge (STORY-94): the user's Pass or Fail on one scenario of a feature at UAT, saved on its card by
 * the server. The scenario is named by its place in the run and its title, so a run shown before the scenarios were
 * written again is refused rather than marking the wrong one.
 */
import { errorMessage } from "@featra/work-format/guards";
import type { ScenarioResult } from "@featra/work-format/uat";
import type { ReviewResult } from "./card-pane.ts";
import type { ServerClient } from "./server-client.ts";

export interface UatBridge {
  /** Saves `result` on scenario `scenario` (its place, from 0) of feature `id`, whose title the run showed. */
  uatResult: (
    dir: string,
    id: string,
    scenario: number,
    title: string,
    result: ScenarioResult,
  ) => Promise<ReviewResult>;
}

export function serverUat(server: ServerClient): UatBridge {
  return {
    uatResult: (dir, id, scenario, title, result) =>
      server.call("feature.uatResult", { dir, id, scenario, title, result }).then(
        (): ReviewResult => ({ ok: true }),
        (err: unknown): ReviewResult => ({ ok: false, error: errorMessage(err) }),
      ),
  };
}

/** A browser tab has no folders, so no runs. */
export function noUat(error: string): UatBridge {
  return { uatResult: async () => ({ ok: false, error }) };
}
