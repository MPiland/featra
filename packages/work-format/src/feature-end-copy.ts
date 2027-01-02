/**
 * Ending a feature (STORY-14, ADR 0037): what the card and the review screen show of it, and what Approve, Accept and
 * Merge to main say (STORY-70). Copy and socket shapes only, so the client can import it without the card parser.
 */
import { PR_STAGE_COPY, seemsReverted } from "./pr-stage.ts";
import { isOneOf, isRecord } from "./utils/guards.ts";

/** What the server knows of a finished feature beyond its card: whether it can merge, and why not. */
export interface FeatureMergeState {
  mergeable: boolean;
  blocked: string | null;
  /** Its PR merged on GitHub at the commit its branch is at, and the feature isn't Done yet: the click finishes it. */
  landed?: true;
  /** Not by a PR: someone brought its branch to the base by hand (BUG-139). */
  byHand?: true;
  /** It is merged and Done, and its card is in progress only on its branch, still open; `blocked` says so (BUG-147). */
  merged?: true;
  /**
   * Its base only seems to have reverted it, and Create PR can't bring it back (BUG-124): Approve records the Accept
   * alone, which setting the card to Done needs, on this branch.
   */
  acceptOnly?: string;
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
  /**
   * Why the button is off, in the order ADR 0037 gives (unfinished stories first); null when it is on. For `merged`, what
   * is left to do, if anything (BUG-147).
   */
  reason: string | null;
  /** The branch it merges into: the project's base branch. */
  base: string;
  /** What the screen says beside the button while it is on: what the click does when it doesn't merge. */
  note?: string;
  /** Approve records, or recorded, the Accept and merges nothing (BUG-124). */
  acceptOnly?: true;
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
    ...(raw.acceptOnly === true ? { acceptOnly: true } : {}),
  };
}

export const FEATURE_END_COPY = {
  merge: (base: string) => `Merge to ${base}`,
  mergeOf: (id: string, base: string) => `Merge ${id} to ${base}`,
  merging: "Merging…",
  approve: "Approve",
  approving: "Approving…",
  approveOf: (id: string) => `Approve ${id}`,
  merged: (base: string) => `Merged to ${base}`,
} as const;

/**
 * What the Dev Lead hears once when `base` reverted a feature, or `seems` to have (BUG-124): only the user brings it
 * back. A merge of the base would bring the revert into its branch. `create`: Create PR does it.
 */
export function revertedNotice(base: string, seems: boolean, create: boolean): string {
  const how = create ? "with Create PR" : `by reverting that on ${base}`;
  return seems
    ? `${base} seems to have reverted this feature. Change nothing and don't merge ${base} in ` +
        `until the user decides: they bring it back ${how}.`
    : `${base} reverted this feature after it was merged. Don't merge ${base} into its branch: ` +
        `the user brings it back ${how}.`;
}

/**
 * The same when Create PR couldn't, for conflicts: what the Dev Lead does on its branch with the commit at `ref`. Git
 * leaves marks in the files `marked`; of one that a side deleted, say, it keeps a side's whole: `kept`, by whose it is.
 */
export function bringBackNotice(
  marked: string,
  ref: string,
  kept: readonly { files: string; of: string }[] = [],
): string {
  const whole = kept.map(({ files, of }) => ` Files kept as ${of} has them, without marks: ${files}.`).join("");
  return (
    `On its branch, run git merge ${ref}, ${marked ? "resolve the conflict marks" : "settle the files below"} and ` +
    `commit. Then the user creates its PR.${marked ? ` Files: ${marked}.` : ""}${whole}` +
    (whole ? " Change or delete each of those, or name it in a commit message to keep it so." : "")
  );
}
export const FEATURE_END_MESSAGES = {
  gone: "That card is gone.",
  notFeature: (id: string) => `${id} isn't a feature.`,
  notActive: (id: string) => `${id} isn't in progress.`,
  accepted: (id: string) => `${id} is already accepted.`,
  unfinished: (id: string, n: number) => `${id} has ${n} unfinished ${n === 1 ? "item" : "items"}.`,
  /** A story or bug whose folder is missing; before which, and what to do (BUG-157). */
  cantRead: (id: string, why: string) => `${id} can't be read. ${why}`,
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
  /**
   * The base got its branch by hand (BUG-139). Its work can be gone again without a sign, so the user checks before they
   * click `button`.
   */
  onBase: (base: string, button: string) =>
    `${base} already has its commits. Check that its work is still there, then click ${button} to mark it Done.`,
  /** That click failed for an accepted feature, which no later read finishes. */
  notDone: "Couldn't mark it Done. Try again.",
  /** The same, and GitHub's base has it Done already, as when it was approved on another computer. */
  doneOnGithub: (base: string) => `${base} on GitHub already has it Done. Bring ${base} up to date here.`,
  settleLater: (base: string) => `Merged. Featra will mark it Done on ${base}.`,
  prClosed: "Its PR is closed.",
  /** Someone changed its open PR's base on GitHub, and what to do (BUG-113). */
  prBase: (branch: string, base: string) =>
    `Its PR now goes into ${branch}. On GitHub, change its base back to ${base}.`,
  /** Its PR was merged into another branch than the base. */
  prElsewhere: (branch: string, base: string) =>
    `Its PR was merged into ${branch}, so ${base} doesn't have its work. Create a PR into ${base} first.`,
  /** The base reverted its merge, or `seems` to have (BUG-124), as its card says it. */
  reverted: PR_STAGE_COPY.featureReverted,
  /** The review screen's, when only the user can say whether it did: before the Accept that Done needs, and after. */
  approveSeems: (base: string) =>
    seemsReverted(base, "approve it, which only records your Accept, then set the card to Done"),
  acceptedSeems: (base: string, branch: string) =>
    `Your Accept is recorded. ${seemsReverted(base, `switch the project to ${branch} and set the card to Done`)}`,
  /** Why Create PR didn't bring it back: nothing was changed or sent. */
  revertedHere: (base: string) => `${base} on GitHub still has its work. Bring ${base} up to date there first.`,
  bringBackBusy: (branch: string) => `${branch} has local changes. Commit or stash them, then create the PR again.`,
  bringBackMoved: (branch: string) => `${branch} moved meanwhile, so nothing was sent. Create the PR again.`,
  /** Why Create PR and the merge refuse a branch that would delete the base's files. */
  bringBackUndone: (branch: string) =>
    `A later commit on ${branch} took out what Create PR brought back. Revert that commit first.`,
  bringBackConflicts: (base: string, files: string) =>
    `Bringing it back conflicts with ${base} in ${files}. Its Dev Lead was told to resolve it. Then create the PR again.`,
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
  /** The same two for an Approve that only records the Accept (BUG-124). */
  approveMoved: (branch: string) => `${branch} moved meanwhile. Approve again.`,
  approveBusy: (branch: string) => `${branch} has local changes. Commit or stash them, then approve again.`,
  /** Git refused to commit the feature's card where its branch is checked out; `why` is git's reason. */
  notCommitted: (id: string, why: string) => `Couldn't commit ${id}'s card, so nothing was saved. ${why}`,
} as const;
