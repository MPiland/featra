/**
 * Where a card's reviewed knowledge lands (STORY-98, STORY-99, ADR 0067): the branch its owner copy is on, the base
 * branch for a card on main, read at its tip now with a copy of the branch there to plan on. Shared by Accept's
 * knowledge and the Inbox's Approve, so both read and name the branch alike.
 */
import type { OwnedCard } from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { treeCopy } from "./knowledge-copy.ts";
import type { createMergeGit } from "./merge-git.ts";
import type { Scan } from "./work-scan.ts";

type MergeGit = ReturnType<typeof createMergeGit>;

/** Why a knowledge file can't be written: it is a link on the branch. */
export const outsideOnBranch = (file: string) =>
  `${file} is a link on the branch, so the knowledge changes can't be written.`;

/** Who the entries name when the hand-in didn't say which session made it: the user who reviewed them. */
export const BY_USER = "Reviewed by the user";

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
