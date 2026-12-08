/**
 * The UAT run's bridge (STORY-94): the user's Pass or Fail on one scenario of a feature at UAT, saved on its card by
 * the server. The scenario is named by its place in the run and its title, so a run shown before the scenarios were
 * written again is refused rather than marking the wrong one. A Fail carries the user's note, and may stop the run
 * there; the run's failures go to the feature's Dev Lead, and so does feedback that isn't a failure (STORY-95).
 */
import { errorMessage } from "@featra/work-format/guards";
import type { ScenarioResult } from "@featra/work-format/uat";
import type { ReviewResult } from "./card-pane.ts";
import type { ServerClient } from "./server-client.ts";

/** What a Fail says besides itself (STORY-95): what went wrong, and whether to send the failures now and stop. */
export interface FailNote {
  note?: string;
  stop?: boolean;
}

export interface UatBridge {
  /** Saves `result` on scenario `scenario` (its place, from 0) of feature `id`, whose title the run showed. */
  uatResult: (
    dir: string,
    id: string,
    scenario: number,
    title: string,
    result: ScenarioResult,
    more?: FailNote,
  ) => Promise<ReviewResult>;
  /** Sends feature `id`'s failures to its Dev Lead, where the send at the run's end didn't go. */
  uatSend: (dir: string, id: string) => Promise<ReviewResult>;
  /** Sends the user's feedback on feature `id`, which isn't a failure, to its Dev Lead. */
  uatFeedback: (dir: string, id: string, text: string) => Promise<ReviewResult>;
}

const answered = (call: Promise<unknown>): Promise<ReviewResult> =>
  call.then(
    (): ReviewResult => ({ ok: true }),
    (err: unknown): ReviewResult => ({ ok: false, error: errorMessage(err) }),
  );

export function serverUat(server: ServerClient): UatBridge {
  return {
    uatResult: (dir, id, scenario, title, result, more = {}) =>
      answered(server.call("feature.uatResult", { dir, id, scenario, title, result, ...more })),
    uatSend: (dir, id) => answered(server.call("feature.uatSend", { dir, id })),
    uatFeedback: (dir, id, text) => answered(server.call("feature.uatFeedback", { dir, id, text })),
  };
}

/** A browser tab has no folders, so no runs. */
export function noUat(error: string): UatBridge {
  const no = async (): Promise<ReviewResult> => ({ ok: false, error });
  return { uatResult: no, uatSend: no, uatFeedback: no };
}
