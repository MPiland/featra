/** FEAT-1's review screen over a feature end's world: what the real local API sends it, and its Approve. */
import { expect } from "vitest";
import type { FeatureReview } from "@featra/work-format";
import type { Connection } from "../src/api-types.ts";
import { createFeatureApi } from "../src/api-feature.ts";
import { createWatchApi } from "../src/api-watch.ts";
import type { FeatureWorld } from "./feature-end-world.ts";

const connection: Connection = { push: () => {}, keep: (_watch, stop) => stop(), unwatch: () => false };

export function reviewScreen(w: FeatureWorld) {
  const at = () => ({ features: w.features, card: (): [string, string] => [w.repo.main, "FEAT-1"] });

  /** Where FEAT-1's approval stands on its review screen, as the local API sends it. */
  async function approval() {
    const none = { checksFor: () => undefined, prState: () => undefined, decorate: <T>(_dir: string, list: T) => list };
    const watch = createWatchApi({ watches: w.watches, allowed: w.allowed, checks: none, prs: none, ...at() });
    return ((await watch("review.watch", {}, 1, connection)) as FeatureReview | null)?.approval;
  }

  /** The review screen's Approve, clicked while it is on. */
  async function clickApprove() {
    expect(await approval()).toMatchObject({ step: "approve", ready: true });
    return createFeatureApi(at())("feature.approve", {});
  }

  /** Its Merge to main, once accepted, the same. */
  async function clickMerge() {
    expect(await approval()).toMatchObject({ step: "merge", ready: true });
    return createFeatureApi(at())("feature.merge", {});
  }

  return { approval, clickApprove, clickMerge };
}
