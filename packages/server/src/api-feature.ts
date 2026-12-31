/**
 * The local API's methods that end a feature (STORY-14, STORY-70): Approve, Create PR, Run checks again and Merge to main
 * (Approve's retry); "Not yet" and its Dismiss (STORY-71); and "Write scenarios again" on a feature at UAT whose Tester
 * couldn't start (STORY-93), the UAT run's Pass and Fail (STORY-94), and its failures and feedback sent to the Dev Lead
 * (STORY-95). All are the user's clicks; without their module each is refused.
 */
import { sendBackParams, UAT_MESSAGES, uatFeedbackParams, uatResultParams } from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import type { ChangesService } from "./feature-changes.ts";
import type { FeatureEnd } from "./feature-end.ts";
import { AcceptOnly } from "./feature-merge-notes.ts";
import type { UatService } from "./uat-service.ts";

export interface FeatureApiDeps {
  features?: Pick<
    FeatureEnd,
    "approve" | "createPr" | "rerunChecks" | "merge" | "mergeState" | "prState" | "checksFor" | "focus"
  >;
  /** Asks for changes on features and dismisses them (STORY-71). */
  changes?: Pick<ChangesService, "ask" | "dismiss">;
  /** Starts a feature's Tester again (STORY-93), and saves the UAT run's results (STORY-94). */
  uat?: Pick<UatService, "retry" | "result" | "send" | "feedback">;
  /** A card's folder, an open project, and its id; throws otherwise. */
  card: (params: unknown) => [dir: string, id: string];
}

export type FeatureMethod =
  | "feature.approve"
  | "feature.createPr"
  | "feature.rerunChecks"
  | "feature.merge"
  | "feature.askChanges"
  | "feature.dismissChanges"
  | "feature.writeScenarios"
  | "feature.uatResult"
  | "feature.uatSend"
  | "feature.uatFeedback";

export function createFeatureApi({ features, changes, uat, card }: FeatureApiDeps) {
  return async (method: FeatureMethod, params: unknown) => {
    const [dir, id] = card(params);
    if (method.startsWith("feature.uat") || method === "feature.writeScenarios") {
      if (!uat) throw new ApiError(method === "feature.writeScenarios" ? UAT_MESSAGES.noSave : UAT_MESSAGES.noResult);
      if (method === "feature.writeScenarios") return uat.retry(dir, id);
      if (method === "feature.uatSend") return uat.send(dir, id);
      if (method === "feature.uatFeedback") {
        const f = uatFeedbackParams(params);
        if (!f) throw new ApiError("Expected { dir, id, text }.");
        return uat.feedback(dir, id, f.text, f.annotations);
      }
      const p = uatResultParams(params);
      if (!p) throw new ApiError("Expected { dir, id, scenario, title, result }.");
      return uat.result(p);
    }
    if (method === "feature.askChanges" || method === "feature.dismissChanges") {
      if (!changes) throw new ApiError("Asking for changes isn't available.");
      if (method === "feature.dismissChanges") return changes.dismiss(dir, id).then(() => null);
      const p = sendBackParams(params);
      if (!p) throw new ApiError("Expected { dir, id, reason }.");
      return changes.ask(dir, id, p.reason);
    }
    if (!features) throw new ApiError("Ending features isn't available.");
    if (method === "feature.approve") {
      return features.approve(dir, id).catch((err: unknown) => {
        // Not a failure (BUG-124): the Accept is recorded, and the review screen says what is next.
        if (err instanceof AcceptOnly) return { remains: [] };
        throw err;
      });
    }
    if (method === "feature.createPr") return features.createPr(dir, id);
    if (method === "feature.rerunChecks") return features.rerunChecks(dir, id);
    return features.merge(dir, id);
  };
}
