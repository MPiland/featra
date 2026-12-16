/**
 * An accepted feature's checks on this computer (STORY-14, ADR 0037): the project's confirmed check command, run at
 * the commit the feature branch is at, in a temporary detached worktree that is removed afterwards. The user's
 * checkouts are never touched, and a branch nobody has checked out can be checked. The result is kept here, for that
 * commit only, and never written to the card: a card commit on the branch would move it past the commit it is for.
 * One run per feature at a time; a run for a commit the branch has moved past, or for a check command since changed,
 * still finishes, and counts for nothing. Worktrees a run left behind (the app quit mid-run) are pruned first.
 */
import { CHECKS_COPY, toIso, type CardChecks, type FeatureChecks, type ProjectConfig } from "@featra/work-format";
import { CHECKS_FAILED } from "./check-requests.ts";
import { RUN_TIMEOUT_MS, type RunControl } from "./check-run.ts";
import { limitedRun, runLimitMs } from "./check-runner.ts";
import type { CheckSettings } from "./check-settings.ts";
import { systemTimers, type Timers } from "./inbox.ts";
import type { MergeGit } from "./merge-git.ts";
import { checkoutAt, removeCheckout } from "./temp-checkout.ts";

/** What the temporary checkouts of feature checks are named after (ADR 0037). */
export const FEATURE_CHECKS_PREFIX = "featra-feature-checks-";

export interface FeatureChecksDeps {
  git: MergeGit;
  settings: Pick<CheckSettings, "confirmed">;
  now: () => Date;
  log: (message: string) => void;
  timeoutMs?: number;
  /** The run limit's clock; the system's by default. */
  timers?: Timers | undefined;
  /** Feature `id`'s run started or ended: the card shows it. */
  changed: (dir: string, id: string) => void;
}

/** What a feature's checks are: the commit and the project's check command they ran with, and what the card shows. */
interface Kept {
  tip: string;
  command: string | null;
  checks: CardChecks;
  noCommand: boolean;
}

const keyOf = (dir: string, id: string) => `${dir}\0${id}`;
const idle = (note: string): CardChecks => ({ running: false, idle: note, last: null, failedAcs: [], note: null });

export function createFeatureChecks(deps: FeatureChecksDeps) {
  const { git, settings, now, log, timeoutMs = RUN_TIMEOUT_MS, timers = systemTimers(), changed } = deps;
  const kept = new Map<string, Kept>();
  const runs = new Map<string, Promise<void>>();
  const active = new Set<RunControl>();
  let closed = false;

  /** Runs `command` at `tip` in a temporary detached worktree; its exit and output. */
  async function runAt(top: string, tip: string, command: string, config: ProjectConfig) {
    const made = await checkoutAt(git, top, tip, FEATURE_CHECKS_PREFIX);
    if (!made.ok) return { code: null, output: made.error, timedOut: false };
    try {
      // The project's own run limit, when it sets one (BUG-78).
      const control = limitedRun(command, made.checkout.folder, runLimitMs(config) ?? timeoutMs, timers);
      active.add(control);
      try {
        return await control.done;
      } finally {
        active.delete(control);
      }
    } finally {
      await removeCheckout(git, made.checkout);
    }
  }

  /** Feature `id`'s checks run at `tip` from the request on, before anything is awaited; the last result still shows. */
  function start(dir: string, id: string, tip: string, command: string) {
    const key = keyOf(dir, id);
    const before = kept.get(key)?.checks.last ?? null;
    const checks = { running: true, idle: null, last: before, failedAcs: [], note: null };
    kept.set(key, { tip, command, checks, noCommand: false });
    changed(dir, id);
  }

  async function execute(dir: string, id: string, top: string, tip: string, config: ProjectConfig) {
    const key = keyOf(dir, id);
    const command = (await settings.confirmed(dir, config)).command;
    const ran = config.checkCommand;
    if (ran === null || command === null) {
      kept.set(key, { tip, command: ran, checks: idle(CHECKS_COPY.noCommand), noCommand: true });
      return changed(dir, id);
    }
    const result = await runAt(top, tip, command, config);
    if (closed) return;
    const passed = result.code === 0;
    const output = passed ? "" : `${result.timedOut ? "Timed out.\n" : ""}${result.output}`;
    const last = { passed, command, at: toIso(now()), output };
    const checks = { running: false, idle: null, last, failedAcs: [], note: null };
    kept.set(key, { tip, command: ran, checks, noCommand: false });
    changed(dir, id);
  }

  /** Runs feature `id`'s checks at `tip`, unless they ran there with this command or run now. `again` runs them anyway. */
  function request(dir: string, id: string, top: string, tip: string, config: ProjectConfig, again = false) {
    const key = keyOf(dir, id);
    const running = runs.get(key);
    if (running) return running;
    const k = kept.get(key);
    if (!again && k?.tip === tip && k.command === config.checkCommand) return Promise.resolve();
    // Running at once (BUG-63): a read between the request and the run must not judge the last result as this one.
    if (config.checkCommand !== null) start(dir, id, tip, config.checkCommand);
    const run = execute(dir, id, top, tip, config)
      .catch((err: unknown) => {
        const why = err instanceof Error ? err.message : String(err);
        log(`Checks for ${id} failed: ${why}`);
        // A run that threw must not leave the card saying it is still running.
        const last = kept.get(key)?.checks.last ?? null;
        const checks = { running: false, idle: null, last, failedAcs: [], note: `${CHECKS_FAILED}${why}` };
        kept.set(key, { tip: "", command: null, checks, noCommand: false });
        changed(dir, id);
      })
      .finally(() => runs.delete(key));
    runs.set(key, run);
    return run;
  }

  return {
    request,

    /** Where feature `id`'s checks stand for `tip`, with the project's check command `command`. */
    verdict(dir: string, id: string, tip: string, command: string | null): FeatureChecks {
      const k = kept.get(keyOf(dir, id));
      if (!k || k.tip !== tip || k.command !== command) return "pending";
      if (k.noCommand) return "no-command";
      if (k.checks.running) return "running";
      return k.checks.last?.passed ? "passed" : "failed";
    },

    /** Whether feature `id`'s checks run now, at whatever commit. */
    running: (dir: string, id: string): boolean => kept.get(keyOf(dir, id))?.checks.running === true,

    /** What the card pane shows of feature `id`'s checks; undefined before any run. */
    checksFor: (dir: string, id: string): CardChecks | undefined => kept.get(keyOf(dir, id))?.checks,

    /** Waits for the runs in flight. */
    idle: async () => {
      while (runs.size) await Promise.all(runs.values());
    },

    close() {
      closed = true;
      for (const control of active) control.cancel();
    },
  };
}

export type FeatureChecksRunner = ReturnType<typeof createFeatureChecks>;
