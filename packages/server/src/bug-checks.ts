/**
 * A bug's checks (STORY-100, ADR 0068). A bug has no worktree: its fix is on its feature's branch (or the base branch),
 * where other work moves on too, so it is checked at its own commit, the newest that changes more than cards. When
 * checks run on this computer they run there in a temporary checkout, whether or not the branch is checked out; when
 * they run in CI, GitHub's checks on that commit (or a later one with its code) are read on the PR interval, and
 * whenever CI can't speak for the commit they run on this computer instead, until CI's verdict replaces that one.
 * Either way a new own commit withdraws a Verified for the one before first, and the evidence goes to the card by
 * `system`.
 */
import {
  bugChecksApply,
  evidenceState,
  isDoneBug,
  toIso,
  type Card,
  type CardChecks,
  type CheckOutcome,
  type OwnedCard,
  type ProjectConfig,
} from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import { ApiError } from "./api-error.ts";
import { readBugCi } from "./bug-ci.ts";
import { checksPlaces, doneReadFromCi } from "./bug-open.ts";
import { planFor, reviewedBugs, waitsOnCi, type Plan } from "./bug-plan.ts";
import { ownedIn } from "./card-actions.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import { ownCommitOf, recordBugEvidence } from "./check-evidence.ts";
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
  done: "That bug is done, so its checks don't run again.",
} as const;

/** What the temporary checkouts of bug checks are named after (ADR 0068). */
export const BUG_CHECKS_PREFIX = "featra-bug-checks-";

/** What the bug checks' PR reads are named on their interval timers. */
export const BUG_CHECKS_READS = "Bug checks";

/** What a bug's card shows, with where its checks run when that is said. */
type Placed = (checks: CardChecks) => CardChecks;

/** A Verified withdrawn: its commit is no longer the bug's own. */
const WITHDRAW: CheckOutcome = { passed: false, acs: [] };

export function createBugChecks(deps: BugChecksDeps) {
  const { observe, allowed, settings, now, lane = createCardLane(), log, runner, timers } = deps;
  const git = createMergeGit(deps.gitCommand);
  // Once closed, a check in flight scans nothing more: the project's watches and scanner may be gone.
  const scanDir = (dir: string) => (requests.isClosed() ? Promise.resolve(null) : deps.scan(dir));
  const requests = createCheckRequests(scanDir, log, BUG_CHECKS_READS);
  const { states, show, request } = requests;
  const writes = { scan: scanDir, lane, now, git };
  const record = (dir: string, id: string, outcome: CheckOutcome, readAt?: string, done = false) =>
    recordBugEvidence(writes, dir, id, outcome, readAt, done);
  const plan = (dir: string, at: { top: string; ref: string }, config: ProjectConfig, own: string) =>
    planFor({ ...deps, git }, dir, at, config, own);

  /**
   * The own commit each bug's CI is read again for, on the interval, though a verdict is recorded for it: CI's test
   * report wasn't read yet, or its checks failed and may be run again.
   */
  const rereads = new Map<string, string>();
  /** The bugs read from CI since Featra started: a restart reads CI once more for a pass whose report may be unread. */
  const checkedOnce = new Set<string>();
  const { inCi, knownInCi, learn } = checksPlaces(settings);
  /** The branch each bug was last seen on, to tell a deleted branch from a card that left review. */
  const branches = new Map<string, { top: string; ref: string }>();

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
      const outcome: CheckOutcome = { passed: ran.passed, acs: ran.acs, head: own, source: "local" };
      if (!(await record(dir, id, outcome))) states.delete(keyOf(dir, id));
      else await show(dir, id, placed(ran.shown(toIso(now()))));
    } finally {
      await removeCheckout(git, made.checkout);
    }
  }

  /**
   * Reads what CI reported for `own`, and records its verdict once every check has finished. `done`: for a bug Done on
   * this computer's verdict for `own`, which CI's replaces.
   */
  async function readCi(dir: string, scan: Scan, card: Card, own: string, planned: Plan, done = false) {
    const key = keyOf(dir, card.id);
    const ci = planned.ci;
    if (!ci) return;
    const read = await readBugCi(dir, card, scan.collected.config, ci.repo, own, ci.reporting, now(), deps);
    if (read.outcome && !(await record(dir, card.id, read.outcome, own, done))) {
      states.delete(key);
      return;
    }
    // Only a read that gave a verdict uses up the read a restart makes again.
    if (read.outcome) checkedOnce.add(key);
    if (!done && read.outcome && (!read.reported || !read.outcome.passed)) rereads.set(key, own);
    else rereads.delete(key);
    await show(dir, card.id, planned.where ? { ...read.checks, where: planned.where } : read.checks);
  }

  /**
   * CI's verdict for the commit bug `owned`, Done on this computer's verdict, was checked at: it replaces that verdict
   * (a pass settles it), and a failure reopens the bug. Only while its feature is open and checks run in CI; until CI
   * has a finished verdict on that code it is read again on the interval. Nothing runs on this computer for it.
   */
  async function readDone(dir: string, scan: Scan, owned: OwnedCard, at: { top: string; ref: string }, asked: boolean) {
    const { card } = owned;
    const checked = evidenceState(card).checkedHead;
    const ci = await inCi(dir, scan.collected.config);
    if (checked === null || !doneReadFromCi(scan, owned, ci)) return asked ? BUG_NOTES.done : null;
    const planned = await plan(dir, at, scan.collected.config, checked);
    await readCi(dir, scan, card, checked, planned, true);
    return null;
  }

  /** Why bug `id` can't be checked now that its card or own commit can't be found: its branch is gone, or it left. */
  async function missing(dir: string, id: string): Promise<string> {
    const key = keyOf(dir, id);
    const seenOn = branches.get(key);
    if (!seenOn || (await git.commitOf(seenOn.top, seenOn.ref))) return BUG_NOTES.gone;
    // Its branch deleted takes its card with it: what was shown of its checks goes too.
    states.delete(key);
    rereads.delete(key);
    branches.delete(key);
    return BUG_NOTES.branchGone;
  }

  /** Whether the verdict recorded for `own` waits on CI still, where checks run there (`waitsOnCi`). */
  async function unsettled(dir: string, key: string, card: Card, config: ProjectConfig, own: string) {
    if (rereads.get(key) === own) return true;
    if (!(await inCi(dir, config))) return false;
    return waitsOnCi(card, config, own, !checkedOnce.has(key));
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
    const at = { top: scan.collected.paths.top, ref: `refs/heads/${branchOf(scan, found.owned)}` };
    branches.set(key, at);
    if (isDoneBug(found.owned.card, config)) return readDone(dir, scan, found.owned, at, asked);
    if (!bugChecksApply(found.owned.card, config)) return BUG_NOTES.gone;
    const own = await ownCommitOf(git, scan, found.owned);
    if (own === null) return missing(dir, id);
    const before = evidenceState(found.owned.card);
    // A Verified for a commit that is no longer the bug's own is withdrawn before anything runs (ADR 0068).
    if (before.verified && before.checkedHead !== own) await record(dir, id, WITHDRAW);
    // Its own commit has a verdict already: nothing runs or is read again unless asked (a commit of cards alone moves
    // nothing), but CI that has more to say for it, or is still to replace this computer's verdict.
    const recorded = before.checkedHead === own;
    if (!asked && recorded && !(await unsettled(dir, key, found.owned.card, config, own))) return null;
    const planned = await plan(dir, at, config, own);
    // This computer's verdict stands until CI can speak for the commit: it isn't run again unless asked.
    if (!asked && recorded && !planned.ci) return null;
    const fresh = recorded ? scan : ((await scanDir(dir)) ?? scan);
    // The card as recorded since (a Verified withdrawn), else as first read.
    const card = ownedIn(fresh, id)?.owned.card ?? found.owned.card;
    if (planned.ci) await readCi(dir, fresh, card, own, planned);
    else {
      rereads.delete(key);
      const placed: Placed = (checks) => (planned.where ? { ...checks, where: planned.where } : checks);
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
    what: BUG_CHECKS_READS,
    refresh: async (dir) => {
      const seen = latest.get(dir);
      if (!seen || !(await inCi(dir, seen.config))) return;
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
    // Where checks run, as resolved, before the first scan: which Done bugs are read depends on it.
    await learn(dir);
    const stop = await requests.watch(dir, observe, (scan) => {
      const bugs = reviewedBugs(scan, !!scan && knownInCi(dir, scan.collected.config));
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
