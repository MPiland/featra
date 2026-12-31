/** What a feature's merge (feature-merge.ts) says: why it is refused or waits, and what stays to do once it is merged. */
import { FEATURE_END_MESSAGES } from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import type { FeatureLook } from "./feature-look.ts";
import { AskedWait, BaseWait, GithubWait, QueuedWait } from "./merge-route.ts";
import type { Reverted } from "./revert-judge.ts";
import { samePath } from "./same-path.ts";

export const MERGE_NOTES = {
  checkedOut: (branch: string, base: string) =>
    `${branch} is still open in the project, so its cards stay there. Switch the project to ${base}.`,
  /** The same in a folder of its own, where the base can't be open too. */
  openIn: (branch: string, folder: string) =>
    `${branch} is still open in ${folder}, so its cards stay there. Switch that folder to another branch.`,
  failed: "Couldn't merge.",
} as const;

/** A merge refused only because the feature's checks still run: a wait, not a verdict (BUG-63). */
export class ChecksStillRunning extends ApiError {
  constructor(blocked: string | null) {
    super(blocked ?? FEATURE_END_MESSAGES.running);
  }
}

/** A merge refused because only the user can say whether the base reverted the feature (BUG-124): Approve is their Accept. */
export class AcceptOnly extends ApiError {}

/** A merge refused because GitHub didn't give the PR, or `checksOnly` its checks: it says nothing of them (BUG-88). */
export const githubUnread = (checksOnly = false) => {
  const m = FEATURE_END_MESSAGES;
  return checksOnly ? new GithubWait(m.unreadClick, m.unread) : new GithubWait(m.prUnreadClick, m.prUnread);
};

/** GitHub took the merge, and then didn't give the PR: it may be merged. */
export const askedUnread = () => new AskedWait(FEATURE_END_MESSAGES.prUnreadClick, FEATURE_END_MESSAGES.prUnread);

/** GitHub took the merge into `base` and has it queued. */
export const queuedFor = (base: string) =>
  new QueuedWait(FEATURE_END_MESSAGES.prQueuedClick(base), FEATURE_END_MESSAGES.prQueued);

/** A merge refused because the feature's PR isn't for `base` (BUG-113): it goes into another branch, or went there. */
export const notForBase = (at: { pr: "retargeted" | "elsewhere"; into: string }, base: string) => {
  const m = FEATURE_END_MESSAGES;
  if (at.pr === "elsewhere") return new ApiError(m.prElsewhere(at.into, base));
  return new BaseWait(m.prBase(at.into, base));
};

/** A merge refused because the base reverted feature `look` (BUG-124). */
export const revertedRefusal = ({ base, branch }: FeatureLook, { seems, unsure, undone }: Reverted) => {
  const m = FEATURE_END_MESSAGES;
  return new ApiError(undone ? m.bringBackUndone(branch) : m.reverted(base, seems, !unsure));
};

/** What stays to do after the merge: a checkout of the feature branch keeps its cards there. */
export function leftover({ root, top, branch, base }: FeatureLook): string[] {
  if (!root) return [];
  return [samePath(root, top) ? MERGE_NOTES.checkedOut(branch, base) : MERGE_NOTES.openIn(branch, root)];
}
