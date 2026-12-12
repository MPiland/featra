/**
 * A bug's checks (STORY-100, ADR 0068). A bug has no worktree: its fix is on its feature's branch (or the base branch),
 * where other work moves on too, so it is checked at its own commit, the newest that changes more than cards. When
 * checks run on this computer they run there in a temporary checkout, whether or not the branch is checked out; when
 * they run in CI, GitHub's checks on that commit (or a later one with its code) are read on the PR interval, and
 * whenever CI can't speak for the commit they run on this computer instead. Either way a new own commit withdraws a
 * Verified for the one before first, and the evidence goes to the card by `system`.
 */
import {
  BUG_CHECKS_COPY,
  bugChecksApply,
  checksWhere,
  evidenceState,
  toIso,
  type Card,
  type CardChecks,
  type CheckOutcome,
  type ProjectConfig,
} from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import { ApiError } from "./api-error.ts";
import { prIncludes, readBugCi, reportingOf, type Reporting } from "./bug-ci.ts";
import { ownedIn } from "./card-actions.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import { ownCommitOf, recordBugEvidence, sameCodeCommits } from "./check-evidence.ts";
import { branchOf } from "./knowledge-branch.ts";
import {
  blankChecks,
  CHECKS_FAILED,
  createCheckRequests,
  keyOf,
  type CommandRunner,
  type Execute,
  type Reviewed,
} from "./check-requests.ts";
import type { CheckSettings } from "./check-settings.ts";
import { locationKey } from "./collect.ts";
import { githubRemote } from "./github-detect.ts";
import type { GithubPrDeps } from "./github-prs.ts";
import type { Timers } from "./inbox.ts";
import { createMergeGit } from "./merge-git.ts";
import { createPrPoller } from "./pr-poller.ts";
import { watchProjects } from "./project-watch.ts";
import { runChecksIn, trustedChecks } from "./story-checks.ts";
import { checkoutAt, removeCheckout } from "./temp-checkout.ts";
import type { Scan } from "./work-scan.ts";
import type { WorkWatches } from "./work-watch.ts";

export interface BugChecksDeps extends GithubPrDeps {
  scan: (dir: string) => Promise<Scan | null>;
  observe: WorkWatches["observe"];
  allowed: Pick<AllowedProjects, "dirs" | "has" | "onChange">;
  settings: Pick<CheckSettings, "github" | "confirmed">;
  now: () => Date;
  lane?: CardLane;
  log: (message: string) => void;
  runner: CommandRunner;
  timers: Timers;
}

export const BUG_NOTES = {
  gone: "That bug isn't in review here.",
  branchGone: "That bug's branch is gone.",
} as const;

/** What the temporary checkouts of bug checks are named after (ADR 0068). */
export const BUG_CHECKS_PREFIX = "featra-bug-checks-";

/** Checks run on this computer, the card saying why with `where`. */
const local = (where: string): Plan => ({ where, ci: null });

/**
 * Where a bug's checks run for its own commit: in CI on `repo`, from what it reported, or on this computer (`ci`
 * null); `where` is what its card says of it, null where the project runs its checks on this computer anyway.
 */
interface Plan {
  where: string | null;
  ci: { repo: string; reporting: Reporting } | null;
}

/** What a bug's card shows, with where its checks run when that is said. */
type Placed = (checks: CardChecks) => CardChecks;

/** A Verified withdrawn: its commit is no longer the bug's own. */
const WITHDRAW: CheckOutcome = { passed: false, acs: [] };

/** The bugs of `scan` in review, each with what a new check depends on: its stage and its branch's tip. */
function reviewedBugs(scan: Scan | null): Reviewed[] {
  if (!scan) return [];
  const { config, heads } = scan.collected;
  return scan.resolution.cards.flatMap(({ card, owner, ownerUnread }): Reviewed[] => {
    if (card.type !== "bug") return [];
    if (ownerUnread) return [{ id: card.id, trigger: "", unread: true }];
    if (!bugChecksApply(card, config)) return [];
    return [{ id: card.id, trigger: `${card.status}@${heads.get(locationKey(owner)) ?? ""}` }];
  });
}

export function createBugChecks(deps: BugChecksDeps) {
  const { observe, allowed, settings, now, lane = createCardLane(), log, runner, timers } = deps;
  const git = createMergeGit(deps.gitCommand);
  // Once closed, a check in flight scans nothing more: the project's watches and scanner may be gone.
  const scanDir = (dir: string) => (requests.isClosed() ? Promise.resolve(null) : deps.scan(dir));
  const requests = createCheckRequests(scanDir, log, "Bug checks");
  const { states, show, request } = requests;
  const record = (dir: string, id: string, outcome: CheckOutcome, readAt?: string) =>
    recordBugEvidence({ scan: scanDir, lane, now, git }, dir, id, outcome, readAt);

  /**
   * The own commit each bug's CI is read again for, on the interval, though a verdict is recorded for it: CI's test
   * report wasn't read yet, or its checks failed and may be run again. Any other recorded verdict is settled.
   */
  const rereads = new Map<string, string>();
  /** The branch each bug was last seen on, to tell a deleted branch from a card that left review. */
  const branches = new Map<string, { top: string; ref: string }>();

  /**
   * Where bug checks run for `own` (ADR 0068): in CI only once a PR includes it and CI has reported on it or on a later
   * commit with its code; on this computer otherwise, with the card saying why.
   */
  async function planFor(dir: string, top: string, ref: string, config: ProjectConfig, own: string): Promise<Plan> {
    if (checksWhere(config, await settings.github(dir)) === "local") return { where: null, ci: null };
    const remote = await githubRemote(dir, deps.gitCommand);
    if (!remote) return local(BUG_CHECKS_COPY.noRemote);
    const included = await prIncludes(dir, remote.repo, own, deps);
    if (included === null) return local(BUG_CHECKS_COPY.ciUnread);
    if (!included) return local(BUG_CHECKS_COPY.local);
    const same = await sameCodeCommits(git, top, own, ref);
    const reporting = await reportingOf(dir, remote.repo, [own, ...same], deps);
    if (reporting === null) return local(BUG_CHECKS_COPY.ciUnread);
    if (reporting === "none") return local(BUG_CHECKS_COPY.ciSilent);
    return { where: BUG_CHECKS_COPY.inCi, ci: { repo: remote.repo, reporting } };
  }

  /**
   * Runs the check command at `own` in a temporary checkout. A request that came in meanwhile doesn't make the run
   * stale: the branch moving under it does, and recording refuses a run for a commit that is no longer the bug's own.
   */
  async function runLocal(dir: string, scan: Scan, card: Card, own: string, placed: Placed) {
    const { config } = scan.collected;
    const id = card.id;
    const trusted = await trustedChecks(settings, dir, config);
    if (trusted.command === null) return show(dir, id, placed({ ...blankChecks(), idle: trusted.idle }));
    await show(dir, id, placed({ ...(states.get(keyOf(dir, id)) ?? blankChecks()), running: true, idle: null }));
    const made = await checkoutAt(git, scan.collected.paths.top, own, BUG_CHECKS_PREFIX);
    if (!made.ok) return show(dir, id, placed({ ...blankChecks(), note: `${CHECKS_FAILED}${made.error}` }));
    const command = { command: trusted.command, testCommand: trusted.testCommand };
    try {
      const closed = () => requests.isClosed();
      const ran = await runChecksIn(
        (c, cwd) => runner.run(c, cwd),
        made.checkout.folder,
        card,
        config,
        command,
        closed,
      );
      if (closed()) return;
      if (!(await record(dir, id, { passed: ran.passed, acs: ran.acs, head: own }))) states.delete(keyOf(dir, id));
      else await show(dir, id, placed(ran.shown(toIso(now()))));
    } finally {
      await removeCheckout(git, made.checkout);
    }
  }

  /** Reads what CI reported for `own`, and records its verdict once every check has finished. */
  async function readCi(dir: string, scan: Scan, card: Card, own: string, ci: NonNullable<Plan["ci"]>, placed: Placed) {
    const key = keyOf(dir, card.id);
    const read = await readBugCi(dir, card, scan.collected.config, ci.repo, own, ci.reporting, now(), deps);
    if (read.outcome && !(await record(dir, card.id, read.outcome))) {
      states.delete(key);
      return;
    }
    if (read.outcome && (!read.reported || !read.outcome.passed)) rereads.set(key, own);
    else rereads.delete(key);
    await show(dir, card.id, placed(read.checks));
  }

  /** Why bug `id` can't be checked now that its card or own commit can't be found: its branch is gone, or it left. */
  async function missing(dir: string, id: string): Promise<string> {
    const key = keyOf(dir, id);
    const seen = branches.get(key);
    if (!seen || (await git.commitOf(seen.top, seen.ref))) return BUG_NOTES.gone;
    // Its branch deleted takes its card with it: what was shown of its checks goes too.
    states.delete(key);
    rereads.delete(key);
    branches.delete(key);
    return BUG_NOTES.branchGone;
  }

  /** One check of bug `id`: null when it ran or needn't, else why not. */
  const execute: Execute = async (dir, id, { asked }) => {
    if (requests.isClosed()) return null;
    const key = keyOf(dir, id);
    const scan = await scanDir(dir);
    const found = ownedIn(scan, id);
    const config = scan?.collected.config;
    if (!scan || !config) return BUG_NOTES.gone;
    if (!found) return missing(dir, id);
    const top = scan.collected.paths.top;
    const ref = `refs/heads/${branchOf(scan, found.owned)}`;
    branches.set(key, { top, ref });
    if (!bugChecksApply(found.owned.card, config)) return BUG_NOTES.gone;
    const own = await ownCommitOf(git, scan, found.owned);
    if (own === null) return missing(dir, id);
    const before = evidenceState(found.owned.card);
    // A Verified for a commit that is no longer the bug's own is withdrawn before anything runs (ADR 0068).
    if (before.verified && before.checkedHead !== own) await record(dir, id, WITHDRAW);
    // Its own commit has a verdict already: nothing runs or is read again unless asked (a commit of cards alone moves
    // nothing), but CI that has more to say for it.
    if (!asked && before.checkedHead === own && rereads.get(key) !== own) return null;
    const plan = await planFor(dir, top, ref, config, own);
    const fresh = before.checkedHead === own ? scan : ((await scanDir(dir)) ?? scan);
    // The card as recorded since (a Verified withdrawn), else as first read.
    const card = ownedIn(fresh, id)?.owned.card ?? found.owned.card;
    const placed: Placed = (checks) => (plan.where ? { ...checks, where: plan.where } : checks);
    if (plan.ci) await readCi(dir, fresh, card, own, plan.ci, placed);
    else {
      rereads.delete(key);
      await runLocal(dir, fresh, card, own, placed);
    }
    return null;
  };
  requests.runs(execute);

  /** Each project as its watch last saw it: its config and its bugs in review. */
  const latest = new Map<string, { config: ProjectConfig; bugs: Reviewed[] }>();
  // Where checks run in CI, its bugs' checks are read again on the project's PR interval, and on focus.
  const poller = createPrPoller({
    timers,
    minutes: (dir) => latest.get(dir)?.config.prRefreshMinutes ?? 2,
    log,
    refresh: async (dir) => {
      const seen = latest.get(dir);
      if (!seen || checksWhere(seen.config, await settings.github(dir)) !== "ci") return;
      await Promise.all(seen.bugs.flatMap((b) => (b.unread ? [] : [request(dir, b.id)])));
    },
  });

  /** The projects read on the interval: only while one has a bug in review and its checks may run in CI. */
  const polling = new Map<string, () => void>();
  const follow = (dir: string) => {
    const seen = latest.get(dir);
    const wanted = !!seen && seen.bugs.length > 0 && seen.config.checksWhere !== "local";
    if (wanted && !polling.has(dir) && !requests.isClosed()) polling.set(dir, poller.start(dir));
    if (!wanted && polling.has(dir)) {
      polling.get(dir)?.();
      polling.delete(dir);
    }
  };

  async function watchProject(dir: string) {
    const stop = await requests.watch(dir, observe, (scan) => {
      const bugs = reviewedBugs(scan);
      if (scan) latest.set(dir, { config: scan.collected.config, bugs });
      // Outside the scan's listeners: starting reads at once.
      queueMicrotask(() => follow(dir));
      return bugs;
    });
    return () => {
      stop();
      latest.delete(dir);
      follow(dir);
    };
  }
  const projects = watchProjects(allowed, watchProject, log, "Bug checks");

  return {
    /** What bug `id`'s card shows of its checks, or undefined before any. */
    checksFor: (dir: string, id: string): CardChecks | undefined => states.get(keyOf(dir, id)),

    /** Checks bug `id` again now (the card's Run checks); refused when it isn't in review. */
    async rerun(dir: string, id: string): Promise<null> {
      const refusal = await request(dir, id, true);
      if (refusal !== null) throw new ApiError(refusal);
      return null;
    },

    /** The window regained focus: CI is read again once things settle. */
    focus: () => poller.focus(),

    /** Waits for the checks in flight. */
    async idle() {
      await poller.idle();
      await requests.idle();
    },

    close() {
      requests.close();
      poller.close();
      projects.close();
    },
  };
}

export type BugChecks = ReturnType<typeof createBugChecks>;
