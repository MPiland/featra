/**
 * Whether checks run in the folder of a merged story, which outlived the merge, are of the work its feature got
 * (BUG-145). The feature's card would otherwise become Verified, and the story Done, for a commit that never got there,
 * or an older one than what did. It asks GitHub, so it runs outside the card lane.
 */
import { isMerged, type Card, type CardChecks, type CheckOutcome, type OwnedCard } from "@featra/work-format";
import { recordStory, type EvidenceDeps } from "./check-evidence.ts";
import { githubRemote } from "./github-detect.ts";
import { readPrAt, type GithubPrDeps } from "./github-prs.ts";
import { landedOf } from "./knowledge-branch.ts";
import type { KeptEvidenceDeps } from "./kept-evidence.ts";
import type { MergeGit } from "./merge-git.ts";
import { cardAt } from "./merge-settle.ts";
import { hasMerged, workOf, type MergedWork } from "./merged-work.ts";
import { ownedIn } from "./owned-card.ts";
import type { Scan } from "./work-scan.ts";

/** Why a pass isn't saved, said after `notSaved`. */
export const UNCOUNTED_WHY = {
  other: "this folder's commit isn't the one that was merged",
  changed: "the folder had changes that weren't committed",
  unknown: "Featra couldn't tell whether this folder's commit was merged",
} as const;

export const UNCOUNTED_COPY = {
  /** In the card's Checks section. */
  notSaved: (why: string) => `Not saved on the card: ${why}.`,
  /** The log's line. */
  logged: (id: string, why: string) => `${id}'s checks weren't saved: ${why}.`,
} as const;

export interface MergedRunDeps extends GithubPrDeps {
  git: MergeGit;
}

/** What a run checked: the commit its folder was at, and whether that was all; null when git couldn't say. */
export interface CheckedWork {
  commit: string;
  clean: boolean | null;
}

/** What `pr` says was merged into `into`; null when it wasn't there, or GitHub didn't say. */
const fromPr = (pr: Awaited<ReturnType<typeof readPrAt>>, into: string): MergedWork | null =>
  pr?.status.state === "merged" && pr.head !== null && (pr.base === undefined || pr.base === into) ? workOf(pr) : null;

/** When card was last merged, as its history has it. */
const mergedAt = (card: Card | null) => card?.history.findLast((e) => e.field === "merged")?.at;

/**
 * What git says went into `into` with the merge that `owned`'s card has last: the first commit there whose card has it,
 * and, where that is a merge, what it merged. Null when no commit there has it.
 */
async function fromBranch(git: MergeGit, top: string, into: string, owned: OwnedCard): Promise<MergedWork | null> {
  const at = mergedAt(owned.card);
  const args = ["log", "--first-parent", "--reverse", "--format=%H %P", `refs/heads/${into}`, "--", owned.path];
  const listed = await git.git(top, args);
  if (at === undefined || listed.code !== 0) return null;
  for (const line of listed.stdout.split(/\r?\n/).filter(Boolean)) {
    const [commit = "", , theirs] = line.split(" ");
    if (mergedAt(await cardAt(git, top, commit, owned.path)) !== at) continue;
    return { head: theirs ?? null, merge: commit };
  }
  return null;
}

/** Why a run on `checked` in the folder of `owned`, a merged story, doesn't count for it; null when it does (`hasMerged`). */
export async function whyUncounted(
  { git, ...github }: MergedRunDeps,
  dir: string,
  scan: Scan,
  owned: OwnedCard,
  { commit, clean }: CheckedWork,
): Promise<string | null> {
  if (clean !== true) return clean === false ? UNCOUNTED_WHY.changed : UNCOUNTED_WHY.unknown;
  const { card } = owned;
  const landed = isMerged(card) ? landedOf(owned) : null;
  if (landed?.owner.kind !== "feature" || !commit) return UNCOUNTED_WHY.unknown;
  const { top } = scan.collected.paths;
  const into = landed.owner.branch;
  const pr = card.pr === null ? null : await readPrAt(dir, card.pr, github);
  if (card.pr !== null && pr === null) return UNCOUNTED_WHY.unknown;
  const merged = fromPr(pr, into) ?? (await fromBranch(git, top, into, owned));
  if (merged === null) return UNCOUNTED_WHY.unknown;
  const remote = async () => (github.ended?.() ? null : ((await githubRemote(dir, github.gitCommand))?.name ?? null));
  if (await hasMerged(git, top, commit, merged, { tip: async () => `refs/heads/${into}`, remote })) return null;
  return merged.head === null ? UNCOUNTED_WHY.unknown : UNCOUNTED_WHY.other;
}

/** What a run that starts now in the folder at `root` checks, at `commit`: `card`, its card's file, isn't work. */
export async function workIn(git: MergeGit, root: string, card: string, commit: string): Promise<CheckedWork> {
  const clean = await git.uncommitted(root, card).then(
    (files) => files.length === 0,
    () => null,
  );
  return { commit, clean };
}

/**
 * Records `outcome`, of a run on `checked` in story `id`'s folder, as `recordStory` does. For a merged story only when
 * it counts: else neither card takes it, and it answers why, which the log says too.
 */
export async function recordRun(
  deps: Omit<EvidenceDeps, "both"> & GithubPrDeps & { both: KeptEvidenceDeps },
  dir: string,
  id: string,
  outcome: CheckOutcome,
  checked: CheckedWork,
): Promise<boolean | string> {
  const saved = await recordStory(deps, dir, id, outcome);
  if (saved !== "unjudged") return saved;
  const scan = await deps.scan(dir);
  const owned = ownedIn(scan, id)?.owned;
  if (!scan || !owned) return false;
  const { git, log } = deps.both;
  const { gitCommand, ghCommand, ghTimeoutMs, ended } = deps;
  const why = await whyUncounted({ git, gitCommand, ghCommand, ghTimeoutMs, ended, log }, dir, scan, owned, checked);
  if (why === null) return (await recordStory({ ...deps, counts: true }, dir, id, outcome)) === true;
  log(UNCOUNTED_COPY.logged(id, why));
  return why;
}

/** `checks` of a run that wasn't saved, with `why` before its own words. */
export const uncounted = (checks: CardChecks, why: string): CardChecks => ({
  ...checks,
  uncounted: true,
  note: [UNCOUNTED_COPY.notSaved(why), checks.note].filter(Boolean).join(" "),
});
