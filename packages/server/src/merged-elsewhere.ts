/**
 * Whether the branch a PR was for has its work though it was merged into another one, as when someone changed the PR's
 * base on GitHub: a story's feature (BUG-104), or a feature's base (BUG-113). It can have it all the same: that branch
 * was merged into it, or the user did it.
 */
import type { MergeGit } from "./merge-git.ts";
import type { ReadPr } from "./story-prs-off-branch.ts";

/** A merged PR, as far as where its work went, the commits it brought, and what CI said of them. */
export type MergedPr = Pick<ReadPr, "url" | "head" | "base" | "merge" | "verdict">;

/**
 * Whether branch `into`, here or on `remote`, has `commit`; null when git can't tell, as when GitHub is
 * out of reach. `into` as GitHub has it is fetched.
 */
async function branchHas(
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

/** Where the work of a merged PR is: in the branch it was for, only in another one, or not known. */
export type Went = "arrived" | "unknown" | { elsewhere: string };

/**
 * Where the work of `pr`, which is merged, went, as far as branch `into` is concerned: `commit` is the last of it, null
 * when that isn't known. `pr` is null when it couldn't be read; `into` may have the commit all the same.
 */
export async function whereWent(
  git: Parameters<typeof branchHas>[0],
  top: string,
  remote: string,
  into: string,
  pr: Pick<MergedPr, "base"> | null,
  commit: string | null,
): Promise<Went> {
  if (pr?.base === into) return "arrived";
  const has = commit === null ? null : await branchHas(git, top, remote, into, commit);
  if (has) return "arrived";
  return has === null || pr?.base === undefined ? "unknown" : { elsewhere: pr.base };
}
