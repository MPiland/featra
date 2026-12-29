/**
 * A story's PR beside its stage (STORY-79): the card and its Work row never say two things that can't both be true. A
 * PR read before the story merged still reads as open; once the story is merged it shows as merged. A PR that went its
 * own way outside Featra keeps its state, and the card says why the two differ.
 */
import type { PrStatus } from "./prs-types.ts";

/** Where the story stands, as far as its PR is concerned. */
export interface StageFacts {
  /** Merged into its feature by Featra (STORY-12). */
  merged: boolean;
  cancelled: boolean;
}

/** `base` seems to have reverted a feature, and Create PR can't bring it back (BUG-124); `then`: what to do if it didn't. */
export const seemsReverted = (base: string, then: string) =>
  `${base} seems to have reverted this feature. To bring it back, revert that on ${base}. If it didn't, ${then}.`;

export const PR_STAGE_COPY = {
  mergedOutside: "The PR was merged outside Featra; the story isn't merged here yet.",
  /** Someone changed its base on GitHub (BUG-104). */
  mergedElsewhere: (branch: string) => `The PR was merged into ${branch}, so its feature doesn't have the work.`,
  /** The same of a feature's PR, which goes into the project's `base` (BUG-113). */
  featureElsewhere: (branch: string, base: string) =>
    `The PR was merged into ${branch}, so ${base} doesn't have the work.`,
  /** `base` reverted the feature after its merge, or `seems` to have (BUG-124); `create`: Create PR is offered. */
  featureReverted: (base: string, seems: boolean, create: boolean) =>
    seems && !create
      ? seemsReverted(base, "set the card to Done")
      : (seems
          ? `${base} seems to have reverted this feature.`
          : `${base} reverted this feature after it was merged.`) +
        (create ? " Create PR brings it back." : ` To bring it back, revert that on ${base}.`),
  closedUnmerged: "The PR was closed without merging.",
  closedMerged: "The PR was closed; the story was merged in Featra.",
  openCancelled: "The story is cancelled, but its PR is still open.",
} as const;

/**
 * The PR status to show beside the stage, and a note when the two differ for a reason the user should know. `elsewhere`
 * is the branch the PR was merged into in place of the feature's.
 */
export function prBesideStage(
  status: PrStatus | null,
  stage: StageFacts,
  elsewhere?: string,
): { status: PrStatus | null; note: string | null } {
  if (!status) return { status, note: null };
  const open = status.state === "open" || status.state === "draft";
  if (stage.merged && (open || status.elsewhere))
    return { status: { state: "merged", checks: status.checks }, note: null };
  if (stage.merged && status.state === "closed") return { status, note: PR_STAGE_COPY.closedMerged };
  if (stage.cancelled && open) return { status, note: PR_STAGE_COPY.openCancelled };
  if (!stage.merged && !stage.cancelled && status.state === "merged")
    return { status, note: elsewhere ? PR_STAGE_COPY.mergedElsewhere(elsewhere) : PR_STAGE_COPY.mergedOutside };
  if (!stage.merged && !stage.cancelled && status.state === "closed")
    return { status, note: PR_STAGE_COPY.closedUnmerged };
  return { status, note: null };
}
