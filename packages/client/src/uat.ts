/**
 * The UAT run's bridge (STORY-94): the user's Pass or Fail on one scenario of a feature at UAT, saved on its card by
 * the server. The scenario is named by its place in the run and its title, so a run shown before the scenarios were
 * written again is refused rather than marking the wrong one. A Fail carries the user's note, and may stop the run
 * there; the run's failures go to the feature's Dev Lead, and so does feedback that isn't a failure (STORY-95).
 */
import type { SentAnnotation } from "@featra/work-format/annotations";
import { errorMessage, isRecord } from "@featra/work-format/guards";
import type { ScenarioResult } from "@featra/work-format/uat";
import type { ServerClient } from "./server-client.ts";

/**
 * What a Fail says besides itself (STORY-95): what went wrong, and whether to send the failures now and stop; and the
 * annotations made in the preview while the scenario was open (STORY-96).
 */
export interface FailNote {
  note?: string;
  stop?: boolean;
  annotations?: SentAnnotation[];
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
  ) => Promise<UatAnswer>;
  /** Sends feature `id`'s failures to its Dev Lead, where the send at the run's end didn't go, or again. */
  uatSend: (dir: string, id: string) => Promise<UatAnswer>;
  /** Sends the user's feedback on feature `id`, which isn't a failure, to its Dev Lead, with its annotations. */
  uatFeedback: (dir: string, id: string, text: string, annotations?: SentAnnotation[]) => Promise<UatAnswer>;
}

/**
 * What a run's call answers: done, refused with why, or done with what went to the Dev Lead: `unsent` says why the
 * failures didn't go (the result is saved all the same), `unrecorded` that the Dev Lead has them but the card didn't
 * record it (ADR 0064).
 */
export type UatAnswer = { ok: true; unsent?: string; unrecorded?: true } | { ok: false; error: string };

const answerOf = (r: unknown): UatAnswer => {
  if (isRecord(r) && typeof r.unsent === "string") return { ok: true, unsent: r.unsent };
  return isRecord(r) && r.recorded === false ? { ok: true, unrecorded: true } : { ok: true };
};

const answered = (call: Promise<unknown>): Promise<UatAnswer> =>
  call.then(answerOf, (err: unknown): UatAnswer => ({ ok: false, error: errorMessage(err) }));

export function serverUat(server: ServerClient): UatBridge {
  return {
    uatResult: (dir, id, scenario, title, result, { annotations, ...more } = {}) =>
      answered(
        server.call("feature.uatResult", {
          dir,
          id,
          scenario,
          title,
          result,
          ...more,
          ...(annotations?.length ? { annotations } : {}),
        }),
      ),
    uatSend: (dir, id) => answered(server.call("feature.uatSend", { dir, id })),
    uatFeedback: (dir, id, text, annotations = []) =>
      answered(server.call("feature.uatFeedback", { dir, id, text, ...(annotations.length ? { annotations } : {}) })),
  };
}

/** A browser tab has no folders, so no runs. */
export function noUat(error: string): UatBridge {
  const no = async (): Promise<UatAnswer> => ({ ok: false, error });
  return { uatResult: no, uatSend: no, uatFeedback: no };
}
