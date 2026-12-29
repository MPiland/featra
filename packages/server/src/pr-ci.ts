/**
 * A story PR's CI evidence (STORY-11): the checks that count are the repo's required checks (every reported check
 * when it requires none), and they count only for the commit the story's branch is at. Checks for a commit the
 * branch has moved past remove Verified and never grant it.
 */
import {
  ciVerdict,
  evidenceState,
  isMerged,
  prCiOutcome,
  type Card,
  type CheckOutcome,
  type PrChecks,
  type PrRead,
} from "@featra/work-format";
import { runGit } from "./git-run.ts";
import { branchTip, readPrAt, requiredChecks, type FoundPr, type GithubPrDeps } from "./github-prs.ts";

/**
 * Whether `pr`'s head isn't the commit the story's branch is at in the repository at `dir`; false when unknown, or when
 * `pr` is merged: its head is then what was merged, wherever the branch is since (BUG-131).
 */
export async function headIsStale(dir: string, card: Card, pr: FoundPr, deps: GithubPrDeps = {}): Promise<boolean> {
  if (pr.head === null || pr.status.state === "merged") return false;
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

/**
 * What CI said of the commit of `card` that `read` was for, which outlives the read (BUG-133); null when it isn't known.
 * A closed PR of merged work whose head the branch has moved past never had its last commits checked.
 */
function verdictOf(card: Card, pr: FoundPr, read: PrRead): PrChecks | null {
  if (!read.stale) return read.verdict;
  return pr.status.state === "closed" && isMerged(card) ? "none" : null;
}

/** A read of a PR's checks: the evidence it is, and what CI said, null when that couldn't be read. */
export interface CiRead {
  outcome: CheckOutcome;
  verdict: PrChecks | null;
}

/**
 * The evidence of a read of `pr`'s checks (`readChecks`). A pass names the PR's head (BUG-128), so an Accept knows which
 * commit CI saw while GitHub can't be read. The checks are asked for after the head: before a pass is recorded for a
 * head, the PR is read again, and says nothing until the next read when it has moved meanwhile, or can't be read.
 */
export async function ciRead(
  dir: string,
  card: Card,
  pr: FoundPr,
  lastHead: string | null | undefined,
  deps: GithubPrDeps = {},
): Promise<CiRead> {
  const read = await readChecks(dir, card, pr, lastHead, deps);
  const outcome = prCiOutcome(read);
  const verdict = verdictOf(card, pr, read);
  if (outcome.passed !== true || pr.head === null) return { outcome, verdict };
  const { verified, checkedHead } = evidenceState(card);
  const recorded = verified && checkedHead === pr.head && ciVerdict(card);
  if (!recorded && (await readPrAt(dir, pr.url, deps))?.head !== pr.head)
    return { outcome: { passed: null, acs: [] }, verdict: null };
  return { outcome: { ...outcome, head: pr.head, source: "ci" }, verdict };
}

/** Removes Verified, and records nothing when it isn't set. */
export const UNVERIFY: CheckOutcome = { passed: false, acs: [] };
