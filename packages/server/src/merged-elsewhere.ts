/**
 * Whether a story's feature has the work of a PR that was merged into another branch (BUG-104), as when someone changed
 * the PR's base on GitHub. The feature can have it all the same: that branch was merged into it, or the user did it.
 */
import type { FoundPr } from "./github-prs.ts";
import type { MergeGit } from "./merge-git.ts";

/** A merged PR, as far as where its work went. */
export type MergedPr = Pick<FoundPr, "url" | "head" | "base">;

/**
 * Whether the feature's branch `into`, here or on `remote`, has `commit`; null when git can't tell, as when GitHub is
 * out of reach. `into` as GitHub has it is fetched.
 */
export async function featureHas(
  git: Pick<MergeGit, "isAncestor" | "fetchTip" | "remoteTip">,
  top: string,
  remote: string,
  into: string,
  commit: string,
): Promise<boolean | null> {
  if (await git.isAncestor(top, commit, `refs/heads/${into}`)) return true;
  const there = await git.fetchTip(top, remote, into);
  if (there) return git.isAncestor(top, commit, there);
  return (await git.remoteTip(top, remote, into)) === null ? false : null;
}
