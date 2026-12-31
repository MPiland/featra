/**
 * Local checks (STORY-56): when checks run on this computer, Featra runs the project's check command in a story's
 * worktree when the story reaches review and when new commits land there, and each linked test of its acceptance
 * criteria. The evidence goes to the card's owner copy, by `system` (ADR 0004).
 *
 * One run per worktree at a time: a request that arrives while one runs queues behind it (at most one, so a burst of
 * commits runs once more), and the run it makes stale is stopped and thrown away (BUG-78). Runs cost no tokens and
 * never block the server.
 */
import {
  CHECKS_COPY,
  checksApply,
  checksWhere,
  LOCAL_RUN,
  toIso,
  type Card,
  type CardChecks,
  type CheckOutcome,
  type OwnerLocation,
  type ProjectConfig,
} from "@featra/work-format";
import type { AllowedProjects } from "./allowed-projects.ts";
import { ApiError } from "./api-error.ts";
import { ownedIn } from "./card-actions.ts";
import { locationKey } from "./collect.ts";
import { createCardLane, type CardLane } from "./card-lane.ts";
import { createHeldChecks } from "./checks-held.ts";
import { blankChecks as blank, createCheckRequests, keyOf, type Execute, type Reviewed } from "./check-requests.ts";
import type { RunResult } from "./check-run.ts";
import { cardRuns, createCommandRunner, type CommandRunner } from "./check-runner.ts";
import type { CheckSettings } from "./check-settings.ts";
import { systemTimers, type Timers } from "./inbox.ts";
import { LINKED_NOTES, runLinkedTests } from "./linked-tests.ts";
import type { GithubPrDeps } from "./github-prs.ts";
import { createMergeGit } from "./merge-git.ts";
import { recordRun, uncounted, workIn, type CheckedWork } from "./merged-run.ts";
import { watchProjects } from "./project-watch.ts";
import type { Scan } from "./work-scan.ts";
import type { WorkWatches } from "./work-watch.ts";

export interface StoryChecksDeps extends Pick<GithubPrDeps, "ghCommand" | "ghTimeoutMs" | "ended"> {
  scan: (dir: string) => Promise<Scan | null>;
  observe: WorkWatches["observe"];
  allowed: Pick<AllowedProjects, "dirs" | "has" | "onChange">;
  settings: Pick<CheckSettings, "github" | "confirmed">;
  now: () => Date;
  lane?: CardLane;
  log: (message: string) => void;
  /** How many commands run at once, across all stories and projects; two by default. */
  limit?: number;
  /** How long one command may run before it is killed, where the project doesn't say (ten minutes by default). */
  timeoutMs?: number;
  /** The timers a command's run limit waits on; the real ones by default. */
  checkTimers?: Timers;
  /** The timers GitHub is asked again on while it isn't known where checks run; the real ones by default. */
  timers?: Timers;
  gitCommand?: string;
  /** The commands' runner, shared with a bug's checks so `limit` holds across both; one of its own by default. */
  runner?: CommandRunner;
}

export const CHECK_NOTES = {
  gone: "That story isn't in review here.",
  ci: "Checks run in CI for this project.",
  checkChanged:
    "The check command was changed in the project's config. Confirm it in Project settings; nothing runs until then.",
  testChanged: "The linked test command was changed in the project's config. Confirm it in Project settings.",
} as const;

/**
 * What runs `card`'s checks in `root`: its confirmed check command, else why nothing runs (none set, or one changed
 * in the config and not confirmed yet).
 */
export async function trustedChecks(settings: StoryChecksDeps["settings"], dir: string, config: ProjectConfig) {
  const trusted = await settings.confirmed(dir, config);
  if (config.checkCommand !== null && trusted.command !== null) {
    return { command: trusted.command, testCommand: trusted.testCommand, idle: null };
  }
  return {
    command: null,
    testCommand: null,
    idle: config.checkCommand === null ? CHECKS_COPY.noCommand : CHECK_NOTES.checkChanged,
  };
}

/**
 * Runs `card`'s checks in `root`: `command`, then each linked test of its criteria. The outcome to record, and what
 * its pane then shows.
 */
export async function runChecksIn(
  run: (command: string, cwd: string) => Promise<RunResult>,
  root: string,
  card: Card,
  config: ProjectConfig,
  trusted: { command: string; testCommand: string | null },
  stale: () => boolean,
) {
  const main = await run(trusted.command, root);
  const without = config.linkedTestCommand === null ? LINKED_NOTES.noTemplate : CHECK_NOTES.testChanged;
  const linked = await runLinkedTests({ card, template: trusted.testCommand, without, root, run, stale });
  const passed = main.code === 0;
  const output = passed ? linked.failures : `${main.timedOut ? "Timed out.\n" : ""}${main.output}`;
  // A criterion proven here keeps that it was a local run (STORY-69): there is no page to link to.
  const acs = linked.acs.map((a) => (a.passed ? { ...a, run: LOCAL_RUN } : a));
  const shown = (at: string): CardChecks => ({
    running: false,
    idle: null,
    last: { passed, command: trusted.command, at, output },
    failedAcs: linked.acs.filter((a) => !a.passed).map((a) => a.ac),
    note: linked.note,
  });
  return { passed, acs, shown };
}

/** The commit the worktree `owner` is at, as `scan` read it. */
const headIn = (scan: Scan, owner: OwnerLocation) =>
  scan.collected.git.trees.find((t) => t.path === scan.collected.roots.get(locationKey(owner)))?.head ?? "";

/** The stories of `scan` whose checks run in their own worktree now. */
function reviewed(scan: Scan | null): Reviewed[] {
  if (!scan) return [];
  const { config } = scan.collected;
  return scan.resolution.cards.flatMap(({ card, owner, ownerUnread }): Reviewed[] => {
    if (owner.kind !== "worktree") return [];
    if (ownerUnread) return [{ id: card.id, trigger: "", unread: true }];
    if (!checksApply(card, config)) return [];
    return [{ id: card.id, trigger: `${card.status}@${headIn(scan, owner)}` }];
  });
}

export function createStoryChecks({
  scan: scanDir,
  observe,
  allowed,
  settings,
  now,
  lane = createCardLane(),
  log,
  limit = 2,
  timeoutMs,
  checkTimers,
  timers = systemTimers(),
  gitCommand,
  ghCommand,
  ghTimeoutMs,
  ended,
  runner = createCommandRunner(limit, timeoutMs, checkTimers),
}: StoryChecksDeps) {
  const requests = createCheckRequests(scanDir, log, "Checks");
  const { states, slots, show, request } = requests;
  const held = createHeldChecks({ settings, timers, log, request });
  /** The commit each story's last recorded run checked: what its evidence is for (STORY-12). */
  const checked = new Map<string, string>();

  const both = { git: createMergeGit(gitCommand), log };
  const evidence = { scan: scanDir, lane, now, gitCommand, ghCommand, ghTimeoutMs, ended, both };
  /**
   * The evidence of `outcome` on the story's owner copy, and its feature's once merged, read fresh in the lane; false
   * when the story left review, or why a run after its merge doesn't count.
   */
  const record = (dir: string, id: string, outcome: CheckOutcome, work: CheckedWork) =>
    recordRun(evidence, dir, id, outcome, work);

  /** One run: null when it ran, else why not. The result is written only if nothing newer was asked for meanwhile. */
  const execute: Execute = async (dir, id, { stale, asked, signal, supersededWhen }) => {
    // A newer run of the story makes this one's result worthless: its commands stop at once (BUG-78).
    supersededWhen(() => true);
    held.started(dir, id);
    const scan = await scanDir(dir);
    const found = ownedIn(scan, id);
    const config = scan?.collected.config;
    if (!scan || !config || !found?.root || found.owned.owner.kind !== "worktree") return CHECK_NOTES.gone;
    if (!checksApply(found.owned.card, config)) return CHECK_NOTES.gone;
    const where = checksWhere(config, await settings.github(dir));
    if (where === "ci") {
      // Its card no longer waits for an answer, and CI is what checks it.
      if (states.get(keyOf(dir, id))?.idle === CHECKS_COPY.whereUnknown) {
        states.delete(keyOf(dir, id));
        await scanDir(dir);
      }
      return CHECK_NOTES.ci;
    }
    if (where === null) {
      if (held.hold(dir, id, asked)) await show(dir, id, { ...blank(), idle: CHECKS_COPY.whereUnknown });
      return null;
    }
    const trusted = await trustedChecks(settings, dir, config);
    if (trusted.command === null) {
      await show(dir, id, { ...blank(), idle: trusted.idle });
      return null;
    }
    const head = headIn(scan, found.owned.owner);
    const work = await workIn(both.git, found.root, found.owned.path, head);
    const before = states.get(keyOf(dir, id)) ?? blank();
    await show(dir, id, { ...before, running: true, idle: null });
    const run = cardRuns(runner, keyOf(dir, id), config, signal);
    const ran = await runChecksIn(run, found.root, found.owned.card, config, trusted, stale);
    if (stale() || requests.isClosed()) return null;
    const outcome: CheckOutcome = { passed: ran.passed, acs: ran.acs, head: head || undefined, source: "local" };
    const saved = await record(dir, id, outcome, work);
    if (saved === false) {
      // The story left review while this ran: there is nothing to show for it.
      states.delete(keyOf(dir, id));
      return null;
    }
    const shown = ran.shown(toIso(now()));
    if (saved === true) checked.set(keyOf(dir, id), head);
    await show(dir, id, saved === true ? shown : uncounted(shown, saved));
    return null;
  };

  requests.runs(execute);

  async function watchProject(dir: string) {
    held.serve(dir);
    const stop = await requests.watch(dir, observe, (scan) => {
      held.saw(dir, scan);
      return reviewed(scan);
    });
    return () => {
      stop();
      held.forget(dir);
    };
  }
  const projects = watchProjects(allowed, watchProject, log, "Checks");
  return {
    /** What the card pane shows of story `id`'s checks, or undefined before any run or idle note. */
    checksFor: (dir: string, id: string): CardChecks | undefined => states.get(keyOf(dir, id)),

    /**
     * The commit story `id`'s evidence is for (STORY-12: a merge needs Verified for the commit it merges): the one its
     * last run here checked, else `stored`, the one its card recorded (a run before a restart); null while a run is in
     * flight, or when neither is known. Never the commit Featra merely saw on start: nothing checked that.
     */
    settledHead(dir: string, id: string, stored: string | null): string | null {
      const key = keyOf(dir, id);
      if (slots.has(key)) return null;
      return checked.get(key) ?? stored;
    },

    /** Runs the checks of story `id` again now (the card's Re-run); refused when they don't run here or the story isn't in review. */
    async rerun(dir: string, id: string): Promise<null> {
      const refusal = await request(dir, id, true);
      if (refusal !== null) throw new ApiError(refusal);
      return null;
    },

    /** Waits for the runs in flight. */
    async idle() {
      await held.idle();
      await requests.idle();
    },

    close() {
      requests.close();
      held.close();
      projects.close();
      runner.cancel();
    },
  };
}

export type StoryChecks = ReturnType<typeof createStoryChecks>;
