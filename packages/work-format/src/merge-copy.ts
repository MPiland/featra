/**
 * What merging a story says (STORY-12), kept apart from the rules so the client reads it without them. Short,
 * sentence case, and the same words in the card pane, the Work row and the Dev Lead's request card.
 */

/** The longest list of files a sentence names before it says how many more there are. */
const LISTED = 5;

/** `files` as one short list: the first few, then how many more. Shared by the merge's and the abandon's wording. */
export function fileList(files: readonly string[]): string {
  const shown = files.slice(0, LISTED).join(", ");
  return files.length > LISTED ? `${shown} and ${files.length - LISTED} more` : shown;
}

/** Story `id`'s PR couldn't be read from GitHub. Shared by the merge's and the abandon's wording. */
export const prUnread = (id: string) => `Couldn't read ${id}'s PR. Try again.`;

/** What stops a merge for now, for a merge Featra makes itself, which it tries again (BUG-92): not for a click. */
export const MERGE_RETRYING = {
  unread: (id: string) => `Couldn't read ${id}'s checks. Trying again.`,
  prUnread: (id: string) => `Couldn't read ${id}'s PR. Trying again.`,
  prComing: (id: string) => `${id}'s PR isn't open yet. Trying again.`,
  prOpening: (id: string) => `Waiting for ${id}'s PR to open.`,
  /** Names no files: while they are put back, each try finds fewer (BUG-118). */
  incomplete: (id: string) => `${id}'s folder is missing files from its last commit. Trying again.`,
  prQueued: (id: string) => `Waiting for GitHub to merge ${id}'s PR.`,
  prBase: (id: string, branch: string, into: string) =>
    `${id}'s PR now goes into ${branch}. It merges once its base on GitHub is ${into} again.`,
} as const;

/** The Inbox item of a story whose PR was merged on GitHub outside Featra (BUG-94, BUG-100). */
export const OUTSIDE_COPY = {
  kind: (id: string) => `${id} was merged on GitHub`,
  /** In its place once `base` reverted feature `id` after that, or `seems` to have (BUG-124). */
  reverted: (id: string, base: string, seems: boolean) => `${base} ${seems ? "seems to have " : ""}reverted ${id}`,
  /** To the card of what it says, in the Inbox. */
  openCard: "Open card",
  openCardOf: (id: string) => `Open ${id}'s card`,
  /** After what is unfinished in the story's folder. */
  notYet: "Until then, it isn't shown as merged here.",
  /**
   * After its PR went into another branch than its feature's (BUG-104). Create PR and Abandon are each offered in some
   * stages only, and the story can move while the item stays, so it names neither.
   */
  elsewhereNext: "Open its card to see what you can do next.",
  dismiss: "Dismiss",
  notDismissed: "Couldn't dismiss this. Try again.",
  dismissLabel: (id: string) => `Dismiss ${id}'s merge on GitHub`,
} as const;

/** The approval the Dev Lead's `request_merge` puts in its chat: the tool row's name. */
export const REQUEST_MERGE_TOOL = "request_merge";

/**
 * What the user does next with a card that waits for them to move it (merged-review.ts): move it to `stage`, clear its
 * design review, which takes it to `stage`, or move it to `stage` to be reviewed there first.
 */
export interface MergedNext {
  do: "move" | "clear" | "review";
  stage: string;
  /** The card needs no Accept after it: a bug where the project doesn't require one. */
  noAccept?: true;
}

/** That, as a sentence. */
function nextStep(next: MergedNext, accepted: boolean): string {
  if (next.do === "clear") return `Clear its design review to move it to ${next.stage}.`;
  if (next.do === "review") return `Move it to ${next.stage}, then clear its design review.`;
  return `Move it to ${next.stage}${accepted || next.noAccept ? "" : ", then accept it"}.`;
}

export const MERGE_COPY = {
  merge: "Merge",
  merging: "Merging…",
  decline: "Decline",
  merged: "Merged",
  /** On a merged story's card (STORY-12): where it went. */
  mergedInto: (branch: string) => `Merged into ${branch}.`,
  /** In its place on one that waits for the user to move it (BUG-136): that it is, and what to do next. */
  mergedInReview: (branch: string, next: MergedNext, accepted: boolean) =>
    `Already merged into ${branch}. ${nextStep(next, accepted)}`,
  /** On a bug that waits for the user to move it, where only that is done to it (BUG-146). */
  nextStep,
  /** The toggle that holds a story back from auto-merge (STORY-61), and the mark on a held story's row. */
  hold: "Hold",
  holdOf: (id: string) => `Hold ${id}`,
  held: "Held",
  /** The request card's question. */
  ask: (story: string, into: string) => `Merge ${story} into ${into}?`,
  /** The request card's line about who asks. */
  asked: "The Dev Lead asks to merge this story.",
  /** On the card and in the session of a story that didn't merge on its own (STORY-60). */
  notMerged: (reason: string) => `Didn't merge on its own. ${reason}`,
} as const;
