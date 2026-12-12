/**
 * A bug's checks (STORY-100, ADR 0068). A bug has no worktree: its fix is on its feature's branch (or the base branch),
 * where other work moves on too, so it is checked at its own commit, the newest that changes more than cards. When
 * checks run on this computer they run there in a temporary checkout, whether or not the branch is checked out; when
 * they run in CI, GitHub's checks on that commit are read on the PR interval. Either way a new own commit withdraws
 * a Verified for the one before first, and the evidence goes to the card by `system`.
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
import { prIncludes, readBugCi } from "./bug-ci.ts";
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
  noRemote: "This project has no GitHub remote to read CI from.",
} as const;

/** What the temporary checkouts of bug checks are named after (ADR 0068). */
export const BUG_CHECKS_PREFIX = "featra-bug-checks-";

/** Where a bug's checks run: on this computer (`repo` null) or in CI on `repo`; `where` is what its card says of it. */
interface Where {
  repo: string | null;
  where: string | null;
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

  /** What each bug's CI report was last read for: its own commit then (ADR 0068). */
  const reported = new Map<string, string>();

  /**
   * Where bug checks run for `own`: on this computer where the project says so, or until a PR includes the commit, and
   * in CI once one does, with the card's words for it when that depends on the PR; else why that can't be told.
   */
  async function whereFor(dir: string, config: ProjectConfig, own: string): Promise<Where | { note: string }> {
    if (checksWhere(config, await settings.github(dir)) === "local") return { where: null, repo: null };
    const remote = await githubRemote(dir, deps.gitCommand);
    if (!remote) return { note: BUG_NOTES.noRemote };
    const included = await prIncludes(dir, remote.repo, own, deps);
    if (included === null) return { note: BUG_CHECKS_COPY.unread };
    return included ? { where: BUG_CHECKS_COPY.inCi, repo: remote.repo } : { where: BUG_CHECKS_COPY.local, repo: null };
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

  /** Reads GitHub's checks on `own`, and records their verdict once every one has finished. */
  async function readCi(dir: string, scan: Scan, card: Card, own: string, repo: string, placed: Placed) {
    const key = keyOf(dir, card.id);
    const read = await readBugCi(dir, card, scan.collected.config, repo, own, now(), deps);
    if (read.outcome && !(await record(dir, card.id, read.outcome))) {
      states.delete(key);
      return;
    }
    if (read.reported) reported.set(key, own);
    else reported.delete(key);
    await show(dir, card.id, placed(read.checks));
  }

  /** Forgets what bug `id`'s card showed of its checks: its branch is gone. */
  function forget(dir: string, id: string) {
    states.delete(keyOf(dir, id));
    reported.delete(keyOf(dir, id));
    return BUG_NOTES.branchGone;
  }

  /** One check of bug `id`: null when it ran or needn't, else why not. */
  async function execute(dir: string, id: string, _stale: () => boolean, asked: boolean): Promise<string | null> {
    if (requests.isClosed()) return null;
    const scan = await scanDir(dir);
    const found = ownedIn(scan, id);
    const config = scan?.collected.config;
    if (!scan || !config) return BUG_NOTES.gone;
    // Its branch deleted takes its card with it: what was shown of its checks goes too.
    if (!found) return forget(dir, id);
    if (!bugChecksApply(found.owned.card, config)) return BUG_NOTES.gone;
    const own = await ownCommitOf(git, scan, found.owned);
    if (own === null) {
      const branch = `refs/heads/${branchOf(scan, found.owned)}`;
      return (await git.commitOf(scan.collected.paths.top, branch)) ? BUG_NOTES.gone : forget(dir, id);
    }
    const before = evidenceState(found.owned.card);
    // A Verified for a commit that is no longer the bug's own is withdrawn before anything runs (ADR 0068).
    if (before.verified && before.checkedHead !== own) await record(dir, id, WITHDRAW);
    const at = await whereFor(dir, config, own);
    if ("note" in at) {
      await show(dir, id, { ...blankChecks(), note: at.note });
      return null;
    }
    // Its own commit has a verdict already: nothing runs again unless asked (a commit of cards alone moves nothing).
    // From CI, a Verified is settled once CI's report for that commit was read too.
    const read = at.repo === null || (before.verified && reported.get(keyOf(dir, id)) === own);
    if (!asked && before.checkedHead === own && read) return null;
    const fresh = before.checkedHead === own ? scan : ((await scanDir(dir)) ?? scan);
    // The card as recorded since (a Verified withdrawn), else as first read.
    const card = ownedIn(fresh, id)?.owned.card ?? found.owned.card;
    const placed: Placed = (checks) => (at.where ? { ...checks, where: at.where } : checks);
    await (at.repo === null ? runLocal(dir, fresh, card, own, placed) : readCi(dir, fresh, card, own, at.repo, placed));
    return null;
  }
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
