/**
 * A story PR's CI evidence (STORY-11): the checks that count are the repo's required checks (every reported check
 * when it requires none), and they count only for the commit the story's branch is at. Checks for a commit the
 * branch has moved past remove Verified and never grant it.
 */
import { prCiOutcome, type Card, type CheckOutcome, type PrRead } from "@featra/work-format";
import { runGit } from "./git-run.ts";
import { branchTip, requiredChecks, type FoundPr, type GithubPrDeps } from "./github-prs.ts";

/** Whether `pr`'s head isn't the commit the story's branch is at in the repository at `dir`; false when unknown. */
export async function headIsStale(dir: string, card: Card, pr: FoundPr, deps: GithubPrDeps = {}): Promise<boolean> {
  if (pr.head === null) return false;
  const tip = await branchTip(dir, card.branch, deps);
  return tip !== null && tip !== pr.head;
}

/**
 * What a push of the story's branch would do for `pr` (STORY-98): "push" when the branch has commits past the PR's head,
 * "behind" when the PR has commits the branch lacks (GitHub's Update branch, say), which a push can't take and only the
 * user can bring in; "sent" when they are at the same commit; "none" when either is unknown.
 */
export async function pushNeed(dir: string, card: Card, pr: FoundPr, deps: GithubPrDeps = {}) {
  if (pr.head === null || !/^[0-9a-f]{7,64}$/i.test(pr.head)) return "none";
  const tip = await branchTip(dir, card.branch, deps);
  if (tip === null) return "none";
  if (tip === pr.head) return "sent";
  const ahead = await runGit(deps.gitCommand ?? "git", dir, ["merge-base", "--is-ancestor", pr.head, tip]);
  return ahead.code === 0 ? "push" : "behind";
}

/** What GitHub says of `pr`'s checks, whose head was `lastHead` at the read before (unknown when undefined). */
export async function readChecks(
  dir: string,
  card: Card,
  pr: FoundPr,
  lastHead: string | null | undefined,
  deps: GithubPrDeps = {},
): Promise<PrRead> {
  const stale = await headIsStale(dir, card, pr, deps);
  const moved = !!lastHead && pr.head !== null && lastHead !== pr.head;
  const required = stale ? null : await requiredChecks(dir, pr.url, deps);
  return { stale, moved, verdict: required === "unrequired" ? pr.status.checks : required };
}

/** Whether `gh` couldn't read the checks `read` was for, which says nothing of whether they passed (BUG-88). */
export const checksUnread = (read: PrRead): boolean => !read.stale && read.verdict === null;

/** The evidence of a read of `pr`'s checks (`readChecks`). */
export const ciRead = async (...args: Parameters<typeof readChecks>): Promise<CheckOutcome> =>
  prCiOutcome(await readChecks(...args));

/** Removes Verified, and records nothing when it isn't set. */
export const UNVERIFY: CheckOutcome = { passed: false, acs: [] };
