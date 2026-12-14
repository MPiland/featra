/**
 * Where a card's reviewed knowledge lands (STORY-98, STORY-99, ADR 0067): the branch its owner copy is on, the base
 * branch for a card on main, read at its tip now with a copy of the branch there to plan on. Shared by Accept's
 * knowledge and the Inbox's Approve, so both read and name the branch alike.
 */
import { isMerged, type OwnedCard, type StoredHandIn } from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { treeCopy } from "./knowledge-copy.ts";
import type { createMergeGit } from "./merge-git.ts";
import type { Scan } from "./work-scan.ts";

type MergeGit = ReturnType<typeof createMergeGit>;

/** Why a knowledge file can't be written: it is a link on the branch. */
export const outsideOnBranch = (file: string) =>
  `${file} is a link on the branch, so the knowledge changes can't be written.`;

/**
 * Who the entries of `stored` name: the session that handed them in, or, when the hand-in didn't say, the user, by
 * what they did with them: "Accepted" at Accept, "Reviewed" in the Inbox.
 */
export const sessionOf = (stored: StoredHandIn, act: "Accepted" | "Reviewed") => stored.from ?? `${act} by the user`;

export type TreeCopy = ReturnType<typeof treeCopy>;

/** A file a knowledge commit writes. */
export interface CommitFile {
  path: string;
  text: string;
}

/** The branch a knowledge commit lands on, the commit it is at, and a copy of the branch there. */
export interface BranchTip {
  top: string;
  branch: string;
  tip: string;
  copy: TreeCopy;
}

/**
 * Where a merged story's card lives for the Inbox: the branch it merged into, its last merge says which. A story
 * worktree git still has (a locked folder, or files of its own not committed) keeps owning the card in the scan, as
 * branch rules never mark a story worktree merged; the merge put the card on that branch all the same. Null for a card
 * a story worktree owns that hasn't merged: its knowledge isn't the Inbox's yet. Any other owner is as it is.
 */
export function landedOf(owned: OwnedCard): OwnedCard | null {
  if (owned.owner.kind !== "worktree") return owned;
  if (!isMerged(owned.card)) return null;
  const into = owned.card.history.findLast((e) => e.field === "merged")?.to;
  return typeof into === "string" && into ? { ...owned, owner: { kind: "feature", branch: into } } : null;
}

/** The branch the knowledge of `owned` lands on: its owner's, the base branch for a card on main. */
export const branchOf = (scan: Scan, { owner }: OwnedCard) =>
  owner.kind === "main" ? scan.collected.git.baseBranch : owner.branch;

/** The commit the branch `owned`'s knowledge lands on is at, read from git now; null when it is gone. */
export const tipOf = (git: MergeGit, scan: Scan, owned: OwnedCard) =>
  git.commitOf(scan.collected.paths.top, `refs/heads/${branchOf(scan, owned)}`);

/** The branch `owned`'s knowledge lands on, at its tip now, and a copy of it there; throws `gone` when it is gone. */
export async function branchTip(
  git: MergeGit,
  scan: Scan,
  owned: OwnedCard,
  gone: (branch: string) => string,
): Promise<BranchTip> {
  const top = scan.collected.paths.top;
  const branch = branchOf(scan, owned);
  const tip = await tipOf(git, scan, owned);
  if (!tip) throw new ApiError(gone(branch));
  return { top, branch, tip, copy: treeCopy(git, top, tip, outsideOnBranch) };
}
