/**
 * Whether checks were of the work a story's merge brought into its feature: the one rule for a run in the folder that
 * outlived its merge (BUG-145, merged-run.ts) and for the Verified a story has as it merges (BUG-152). They were when
 * their commit is the head that was merged, or differs from it in cards alone, or is in the feature's history with all
 * of that in its own. An older commit is in that history too, but lacks what was merged after it. That head may also have
 * the feature merged into it since, as GitHub's Update branch does, when that is all it has more (`updated`).
 */
import { ciVerdict, evidenceState, sameCodeArgs, withCheckEvidence, withoutPass } from "@featra/work-format";
import type { Card, ProjectConfig } from "@featra/work-format";
import { NO_PROMPTS } from "./git-run.ts";
import type { MergeGit } from "./merge-git.ts";
import { moveRefs } from "./own-commits.ts";
import type { ReadPr } from "./story-prs-off-branch.ts";

type Git = Pick<MergeGit, "git" | "isAncestor" | "commitOf" | "mergeTree">;

export interface MergedWork {
  /** The head that was merged; null when that can't be told. */
  head: string | null;
  /** The commit that its merge, squash or rebase put last on the feature's branch, when known. */
  merge: string | null;
}

/** The same as the merge settles; `passed` when CI passed that head. */
export interface MergedNow extends MergedWork {
  passed: boolean;
}

/** The feature's branch that has the work, asked for only when it is needed: null when unknown. */
export interface MergedInto {
  /** A ref or commit of it here. */
  tip: () => Promise<string | null>;
  /** The remote GitHub is, which may have commits that aren't here. */
  remote: () => Promise<string | null>;
}

/** What was merged with `pr`, whose work is in the feature. */
export const workOf = ({ head, merge }: Pick<ReadPr, "head" | "merge">): MergedWork => ({
  head,
  merge: merge ?? null,
});

/** The same as `workOf`, with what CI was last read to say of that head. */
export const mergedNow = (pr: Pick<ReadPr, "head" | "merge" | "verdict">): MergedNow => ({
  ...workOf(pr),
  passed: pr.head !== null && pr.verdict === "passing",
});

/** Whether story `card` is Verified for another commit than `head`, and says for which. */
export function passedElsewhere(card: Card, head: string | null): boolean {
  const { verified, checkedHead } = evidenceState(card);
  return verified && checkedHead !== null && checkedHead !== head;
}

/** How long GitHub has to give a commit that isn't here: the story waits for it to settle. */
const FETCH_MS = 15_000;
/** How many commits that brought the feature in, or changed cards alone, are looked at. */
const UPDATES = 50;

/** Whether `commit` is here, fetched by its name when it wasn't: GitHub keeps a PR's head, also without its branch. */
async function brought(git: Git, top: string, commit: string, { remote }: MergedInto): Promise<boolean> {
  if ((await git.commitOf(top, commit)) !== null) return true;
  const from = await remote();
  if (from === null) return false;
  // Through moveRefs, as every fetch: git 2.48 or later can move `origin/HEAD` on one (ADR 0066).
  const args = ["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", from, commit];
  const options = { env: NO_PROMPTS, signal: AbortSignal.timeout(FETCH_MS) };
  const fetched = await moveRefs((dir, a) => git.git(dir, a, options), top, args).catch(() => null);
  return fetched?.code === 0;
}

const sameCode = async (git: Git, top: string, a: string, b: string) =>
  (await git.git(top, sameCodeArgs(a, b))).code === 0;

/** Whether `merge` has exactly the files git makes of its parents by itself, without a conflict or another change. */
async function clean(git: Git, top: string, merge: string, ours: string, theirs: string): Promise<boolean> {
  const made = await git.mergeTree(top, ours, theirs).catch(() => null);
  if (made === null || "conflicts" in made) return false;
  return (await git.git(top, ["rev-parse", `${merge}^{tree}`])).stdout.trim() === made.tree;
}

/**
 * Whether the head of `work` is `commit` with nothing more than clean merges of the feature, and commits of cards alone.
 * The feature is taken as it was before this merge: after it, whatever the head brought is in its history.
 */
async function updated(
  git: Git,
  top: string,
  commit: string,
  { head, merge }: MergedWork,
  feature: string,
): Promise<boolean> {
  if (head === null) return false;
  const before = merge !== null && (await git.isAncestor(top, merge, feature)) ? `${merge}^1` : feature;
  if (await git.isAncestor(top, head, before)) return false;
  let at = head;
  for (let i = 0; i < UPDATES; i++) {
    if (await sameCode(git, top, at, commit)) return true;
    const parents = await git.git(top, ["rev-parse", `${at}^@`]);
    const [ours, theirs, more] = parents.stdout.split(/\r?\n/).filter(Boolean);
    if (parents.code !== 0 || !ours || more) return false;
    const adds = theirs
      ? (await git.isAncestor(top, theirs, before)) && (await clean(git, top, at, ours, theirs))
      : await sameCode(git, top, ours, at);
    if (!adds) return false;
    at = ours;
  }
  return false;
}

/**
 * Whether checks that ran here on `commit` count for `work`, which is in the feature `into`. For CI's (`ci`) the head
 * having the feature merged in isn't enough: CI has its own word on that head.
 */
export async function hasMerged(
  git: Git,
  top: string,
  commit: string,
  work: MergedWork,
  into: MergedInto,
  ci = false,
): Promise<boolean> {
  const { head, merge } = work;
  if (commit === head) return true;
  const here = head !== null && (await brought(git, top, head, into));
  if (here && (await sameCode(git, top, head, commit))) return true;
  const feature = await into.tip();
  if (feature === null) return false;
  if (await git.isAncestor(top, commit, feature))
    for (const all of [head, merge]) if (all !== null && (await git.isAncestor(top, all, commit))) return true;
  return here && !ci && updated(git, top, commit, work, feature);
}

/**
 * Story `card` with what its checks said of `work`, which merges at `at`. CI's pass of that head is recorded; a Verified
 * of another commit goes, also when that can't be told. One whose card doesn't say which commit it was for stands, as
 * an older Featra left it.
 */
export async function checkedAsMerged(
  git: Git,
  top: string,
  { card, config, at }: { card: Card; config: ProjectConfig; at: string },
  work: MergedNow,
  into: MergedInto,
): Promise<Card> {
  const { verified, checkedHead } = evidenceState(card);
  if (!verified || checkedHead === null) return card;
  if (work.passed && work.head !== null) {
    const pass = { passed: true, acs: [], head: work.head, source: "ci" as const };
    return withCheckEvidence(card, config, pass, "system", at);
  }
  const counts = await hasMerged(git, top, checkedHead, work, into, ciVerdict(card));
  return counts ? card : withoutPass(card, config, "system", at);
}
