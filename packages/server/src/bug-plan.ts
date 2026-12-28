/**
 * Where a bug's checks run for a commit, and whether a verdict recorded for it still waits on CI (STORY-100, ADR 0068).
 * CI speaks for a commit only once a PR includes it and CI has reported on it or on a later commit with its code;
 * until then the checks run on this computer, and that verdict stands only until CI's replaces it. What waits on CI is
 * worked out from the card, so a restart knows it too.
 */
import {
  BUG_CHECKS_COPY,
  bugChecksApply,
  checksWhere,
  ciLater,
  ciVerdict,
  evidenceState,
  provenCommits,
  sameCodeArgs,
  type Card,
  type ProjectConfig,
} from "@featra/work-format";
import { prsWith, reportingOf, type PrWith, type Reporting } from "./bug-ci.ts";
import { doneReadFromCi } from "./bug-open.ts";
import { sameCodeCommits } from "./check-evidence.ts";
import type { Reviewed } from "./check-requests.ts";
import type { CheckSettings } from "./check-settings.ts";
import { locationKey } from "./collect.ts";
import { githubRemote } from "./github-detect.ts";
import type { GithubPrDeps } from "./github-prs.ts";
import type { MergeGit } from "./merge-git.ts";
import type { Scan } from "./work-scan.ts";

/**
 * Where a bug's checks run for a commit: in CI on `repo`, from what it reported, or on this computer (`ci` null);
 * `where` is what its card says of it, null where the project runs its checks on this computer anyway.
 */
export interface Plan {
  where: string | null;
  ci: { repo: string; reporting: Reporting } | null;
  /** CI finished on a later commit with other code only (a PR's head): this computer's verdict stands for good. */
  later?: boolean;
  /** The feature's PR merged on GitHub: nothing can wait on the bug any more, so nothing is read for it. */
  landed?: boolean;
  /** It isn't known where the project's checks run, so nothing runs or is read yet (BUG-97). */
  held?: boolean;
}

export interface PlanDeps extends GithubPrDeps {
  settings: Pick<CheckSettings, "github">;
  git: MergeGit;
}

/** Checks run on this computer, the card saying why with `where`. */
const local = (where: string): Plan => ({ where, ci: null });

/**
 * Whether `feature`'s PR merged into `base` on GitHub, among the PRs that include a commit: one merged from that branch
 * into the base, not into another branch (BUG-113), and none from it open again (a branch reused after its merge is open once more).
 */
const landedFrom = (prs: PrWith[], feature: string, base: string) =>
  prs.some((pr) => pr.merged && pr.branch === feature && pr.base === base) &&
  !prs.some((pr) => pr.open && pr.branch === feature);

/**
 * Where bug checks run for `own` (ADR 0068): in CI only once a PR includes it and CI has reported on it or on a later
 * commit on `ref` with its code; on this computer otherwise, with the card saying why. Once CI finished on a PR's later
 * head with other code, and on none with this code, it never will: this computer's verdict stands (`later`). With
 * `feature`, a Done bug's feature branch: its PR merged on GitHub (`landed`) means nothing waits on the bug.
 */
export async function planFor(
  deps: PlanDeps,
  dir: string,
  at: { top: string; ref: string },
  config: ProjectConfig,
  own: string,
  feature?: string,
): Promise<Plan> {
  const place = checksWhere(config, await deps.settings.github(dir));
  if (place !== "ci") return { where: null, ci: null, held: place === null };
  const remote = await githubRemote(dir, deps.gitCommand);
  if (!remote) return local(BUG_CHECKS_COPY.noRemote);
  const prs = await prsWith(dir, remote.repo, own, deps);
  if (prs === null) return local(BUG_CHECKS_COPY.ciUnread);
  // GitHub doesn't have the commit yet: no PR includes it, and nothing more is asked about it.
  if (prs === "missing" || prs.length === 0) return local(BUG_CHECKS_COPY.local);
  if (feature && landedFrom(prs, feature, config.baseBranch)) return { where: null, ci: null, landed: true };
  const same = await sameCodeCommits(deps.git, at.top, own, at.ref);
  // Each PR's head is compared with `own` itself, wherever it is on the branch: one this computer doesn't have (a merge
  // GitHub made, as Update branch does) is taken for other code.
  const heads = { same: [] as string[], other: [] as string[] };
  for (const head of new Set(prs.flatMap((pr) => (pr.head && pr.head !== own ? [pr.head] : [])))) {
    if (same.includes(head)) continue;
    const quiet = (await deps.git.git(at.top, sameCodeArgs(own, head))).code === 0;
    (quiet ? heads.same : heads.other).push(head);
  }
  const reporting = await reportingOf(dir, remote.repo, [own, ...same, ...heads.same], deps);
  if (reporting === null) return local(BUG_CHECKS_COPY.ciUnread);
  if (reporting !== "none") return { where: BUG_CHECKS_COPY.inCi, ci: { repo: remote.repo, reporting } };
  // CI on a head with other code is that commit's verdict, never this code's: it only says CI won't report on this code.
  const later = await reportingOf(dir, remote.repo, heads.other, deps);
  if (later === null) return local(BUG_CHECKS_COPY.ciUnread);
  if (later !== "none" && later.checks.verdict !== "pending") return { ...local(BUG_CHECKS_COPY.ciLater), later: true };
  return local(BUG_CHECKS_COPY.ciSilent);
}

/**
 * Whether the verdict `card` records for `own`, its own commit, still waits on CI where checks run there (PR #140
 * re-review): one from this computer (CI's replaces it once it can speak for the commit), or CI's failure (its checks
 * may be run again on GitHub). `unreadReport`: CI's pass may not have had its test report read yet, which a restart
 * can't know but from a linked criterion not proven at `own`.
 */
export function waitsOnCi(card: Card, config: ProjectConfig, own: string, unreadReport: boolean): boolean {
  if (ciLater(card)) return false;
  if (!ciVerdict(card) || !evidenceState(card).verified) return true;
  if (!unreadReport || !config.testReportArtifact) return false;
  const proven = provenCommits(card);
  return card.acs.some((ac, i) => !!ac.test && proven.get(i + 1) !== own);
}

/**
 * The bugs of `scan` each with what a new check depends on, its stage and its branch's tip: those in review, and where
 * its checks run in CI (`ci`, as resolved) those Done on this computer's verdict in a feature still open, which CI's is
 * still to replace.
 */
export function reviewedBugs(scan: Scan | null, ci: boolean): Reviewed[] {
  if (!scan) return [];
  const { config, heads } = scan.collected;
  return scan.resolution.cards.flatMap((owned): Reviewed[] => {
    const { card, owner, ownerUnread } = owned;
    if (card.type !== "bug") return [];
    if (ownerUnread) return [{ id: card.id, trigger: "", unread: true }];
    if (!bugChecksApply(card, config) && !doneReadFromCi(scan, owned, ci)) return [];
    return [{ id: card.id, trigger: `${card.status}@${heads.get(locationKey(owner)) ?? ""}` }];
  });
}
