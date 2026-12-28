/**
 * Ending a feature (STORY-14, ADR 0037): what the card and the review screen show of it, and what Approve, Accept and
 * Merge to main say (STORY-70). Copy and socket shapes only, so the client can import it without the card parser.
 */
import { PR_STAGE_COPY } from "./pr-stage.ts";
import { isOneOf, isRecord } from "./utils/guards.ts";

/** What the server knows of a finished feature beyond its card: whether it can merge, and why not. */
export interface FeatureMergeState {
  mergeable: boolean;
  blocked: string | null;
  /** Its PR merged on GitHub at the commit its branch is at, and the feature isn't Done yet: the click finishes it. */
  landed?: true;
}

/**
 * Where a feature's approval stands on its review screen (STORY-70): `approve` offers Approve, which accepts and merges
 * in one click; `merge` is a feature accepted whose merge hasn't happened (it failed, or it was accepted before
 * Approve), offering Merge to main again; `merged` is Done, merged to the base.
 */
export const APPROVAL_STEPS = ["approve", "merge", "merged"] as const;
export type ApprovalStep = (typeof APPROVAL_STEPS)[number];

export interface FeatureApproval {
  step: ApprovalStep;
  /** Nothing stops the step's button now. */
  ready: boolean;
  /** Why the button is off, in the order ADR 0037 gives (unfinished stories first); null when it is on. */
  reason: string | null;
  /** The branch it merges into: the project's base branch. */
  base: string;
  /** What the screen says beside the button while it is on: its PR merged on GitHub, and the click finishes it. */
  note?: string;
}

export function normalizeFeatureApproval(raw: unknown): FeatureApproval | null {
  if (!isRecord(raw) || !isOneOf(APPROVAL_STEPS, raw.step)) return null;
  const reason = typeof raw.reason === "string" && raw.reason ? raw.reason : null;
  return {
    step: raw.step,
    ready: raw.ready === true && reason === null,
    reason,
    base: typeof raw.base === "string" && raw.base ? raw.base : "main",
    ...(reason === null && typeof raw.note === "string" && raw.note ? { note: raw.note } : {}),
  };
}

export const FEATURE_END_COPY = {
  merge: (base: string) => `Merge to ${base}`,
  mergeOf: (id: string, base: string) => `Merge ${id} to ${base}`,
  merging: "Merging…",
  approve: "Approve",
  approveOf: (id: string) => `Approve ${id}`,
  merged: (base: string) => `Merged to ${base}`,
} as const;

/**
 * What the Dev Lead hears once when `base` reverted a feature, or `seems` to have (BUG-124). A merge of the base would
 * bring the revert into its branch; and when the guess is wrong, only its branch can say so.
 */
export const revertedNotice = (base: string, seems: boolean): string =>
  seems
    ? `${base} seems to have reverted this feature. The user brings it back with Create PR. ` +
      `If ${base} is right, take the changes out on its branch, and the user merges it.`
    : `${base} reverted this feature after it was merged. Don't merge ${base} into its branch: ` +
      "the user brings it back with Create PR.";

/** The same when Create PR couldn't, for conflicts in `files`: what the Dev Lead does on its branch. */
export const bringBackNotice = (base: string, merge: string, files: string): string =>
  `Create PR couldn't bring it back: conflicts in ${files}. Merge ${base} into its branch, ` +
  `revert ${base}'s revert of ${merge.slice(0, 9)} there, and resolve them.`;

export const FEATURE_END_MESSAGES = {
  gone: "That card is gone.",
  notFeature: (id: string) => `${id} isn't a feature.`,
  notActive: (id: string) => `${id} isn't in progress.`,
  accepted: (id: string) => `${id} is already accepted.`,
  unfinished: (id: string, n: number) => `${id} has ${n} unfinished ${n === 1 ? "item" : "items"}.`,
  empty: (id: string) => `${id} has nothing done yet.`,
  noBranch: (id: string) => `${id} has no branch.`,
  uat: "Waiting for UAT.",
  notAccepted: (id: string) => `Accept ${id} first.`,
  merging: (id: string) => `${id} is already merging.`,
  behind: (base: string) => `${base} has moved on. The Dev Lead is merging it in.`,
  conflicts: (base: string) => `It conflicts with ${base}. The Dev Lead is merging ${base} in.`,
  noPr: "Open its PR first.",
  /** Create PR did, and then the project couldn't be read to record it; before why (BUG-115). */
  prOpened: "Its PR is open.",
  checking: "Checking…",
  prMergedBehind: "Its PR merged without this computer's latest commits.",
  landed: "Merged on GitHub. Approve to finish.",
  settleLater: (base: string) => `Merged. Featra will mark it Done on ${base}.`,
  prClosed: "Its PR is closed.",
  /** Someone changed its open PR's base on GitHub, and what to do (BUG-113). */
  prBase: (branch: string, base: string) =>
    `Its PR now goes into ${branch}. On GitHub, change its base back to ${base}.`,
  /** Its PR was merged into another branch than the base. */
  prElsewhere: (branch: string, base: string) =>
    `Its PR was merged into ${branch}, so ${base} doesn't have its work. Create a PR into ${base} first.`,
  /** The base reverted its merge, or `seems` to have (BUG-124); `create`: Create PR brings it back. */
  reverted: (base: string, seems: boolean, create: boolean) =>
    `${PR_STAGE_COPY.featureReverted(base, seems)}${create ? " Create a PR to bring it back." : ""}`,
  /** Why Create PR didn't bring it back: nothing was changed or sent. */
  revertedHere: (base: string) => `${base} on GitHub still has its work. Bring ${base} up to date there first.`,
  bringBackBusy: (branch: string) => `${branch} has local changes. Commit or stash them, then create the PR again.`,
  bringBackMoved: (branch: string) => `${branch} moved meanwhile, so nothing was sent. Create the PR again.`,
  bringBackConflicts: (base: string, files: string) =>
    `Bringing it back conflicts with ${base} in ${files}, so nothing was changed. Ask the Dev Lead.`,
  remoteAhead: (branch: string) =>
    `${branch} has commits on GitHub that this computer doesn't. Bring it up to date from GitHub first.`,
  running: "Checks are running.",
  failed: "Checks failed.",
  pending: "Checks haven't passed on its latest commit yet.",
  /** GitHub couldn't be read, so whether they passed isn't known; Featra reads them again soon (BUG-88). */
  unread: "Couldn't read its checks. Trying again.",
  /** The same for its PR: its checks may have passed on this computer. */
  prUnread: "Couldn't read its PR. Trying again.",
  /** The same two for the user's own click, Merge to main or Approve, which Featra doesn't try again. */
  unreadClick: "Couldn't read its checks. Try again.",
  prUnreadClick: "Couldn't read its PR. Try again.",
  /** GitHub took the merge but hasn't made it, as behind a merge queue: for Featra's own try, and for the click. */
  prQueued: "Waiting for GitHub to merge its PR.",
  prQueuedClick: (base: string) => `GitHub hasn't merged its PR yet. Featra marks it Done once ${base} has it.`,
  noCommand: "Set a check command in Project settings.",
  baseBusy: (base: string) => `${base} has local changes. Commit or stash them, then merge again.`,
  /** The same when its PR merged on GitHub already: Featra settles it by itself, so nobody merges again (BUG-122). */
  settleBusy: (base: string) => `${base} has local changes. Commit or stash them; Featra then marks the feature Done.`,
  moved: (branch: string) => `${branch} moved meanwhile. Merge again.`,
  /** Git refused to commit the feature's card where its branch is checked out; `why` is git's reason. */
  notCommitted: (id: string, why: string) => `Couldn't commit ${id}'s card, so nothing was saved. ${why}`,
} as const;
