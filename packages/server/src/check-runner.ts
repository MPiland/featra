/**
 * The runner of card checks' commands (STORY-56), shared by a story's checks and a bug's: at most `limit` commands at
 * once across every card and project (two by default). One card holds at most one slot at a time, and cards waiting
 * take turns: check-requests already runs a card's checks one at a time, and the runner guarantees it for any caller
 * (BUG-78, ADR 0070). A run is killed with its children
 * at its limit, the project's own when it sets one, and at once when it is stopped (a newer run of its card replaced
 * it). Runs cost no tokens and never block the server.
 */
import type { ProjectConfig } from "@featra/work-format";
import { RUN_TIMEOUT_MS, runCommand, type RunControl, type RunResult } from "./check-run.ts";
import { systemTimers, type Timers } from "./inbox.ts";

export interface RunOptions {
  /** The card the run is for (`keyOf` its project and id): it holds at most one slot at a time. */
  card: string;
  /** How long it may run before it is killed; the runner's own limit when left out. */
  limitMs?: number;
  /** Stops the run: one waiting for a slot leaves the line, one running is killed with its children. */
  signal?: AbortSignal;
}

/** What a run stopped before it ended gives: no exit code, so nothing passed. */
const STOPPED: RunResult = { code: null, output: "", timedOut: false };

/** What the run limit's timers are named, so a clock moved by hand can tell them apart. */
export const RUN_LIMIT_TIMER = "Check run limit";

/** How long the project lets one check command run, when it sets that (`checkTimeoutMinutes`). */
export const runLimitMs = (config: ProjectConfig) =>
  config.checkTimeoutMinutes === null ? undefined : config.checkTimeoutMinutes * 60_000;

/**
 * Runs `command` in `cwd`, killed with its children once `limitMs` has passed on `timers`: the one run limit of every
 * check's command, a card's and a feature's (BUG-78).
 */
export function limitedRun(command: string, cwd: string, limitMs: number, timers: Timers): RunControl {
  const control = runCommand(command, cwd, null);
  let timedOut = false;
  const timer = timers.set(
    () => {
      timedOut = true;
      control.cancel();
    },
    limitMs,
    RUN_LIMIT_TIMER,
  );
  const done = control.done
    .then((result) => ({ ...result, timedOut: result.timedOut || timedOut }))
    .finally(() => timers.clear(timer));
  return { ...control, done };
}

export function createCommandRunner(limit = 2, timeoutMs = RUN_TIMEOUT_MS, timers: Timers = systemTimers()) {
  const active = new Set<RunControl>();
  /** The cards holding a slot: one each, so its size is the slots taken. */
  const holding = new Set<string>();
  /** Each waiting card's runs, in order; the cards in the order of their turns. */
  const waiting = new Map<string, (() => void)[]>();

  /** Gives free slots to the cards waiting, in turn: a card that gets one goes to the back of the line. */
  const pump = () => {
    // A copy of the line: giving a card its turn moves it to the back.
    for (const card of Array.from(waiting.keys())) {
      if (holding.size >= limit) return;
      if (holding.has(card)) continue;
      const queue = waiting.get(card) ?? [];
      const go = queue.shift();
      waiting.delete(card);
      if (queue.length) waiting.set(card, queue);
      holding.add(card);
      go?.();
    }
  };

  /** Waits for a slot for `card`: true once it holds one, false when `signal` stopped the run first. */
  const turn = (card: string, signal?: AbortSignal) =>
    new Promise<boolean>((resolve) => {
      if (signal?.aborted) return resolve(false);
      const go = () => {
        signal?.removeEventListener("abort", leave);
        resolve(true);
      };
      const leave = () => {
        const queue = waiting.get(card) ?? [];
        if (!queue.includes(go)) return;
        queue.splice(queue.indexOf(go), 1);
        if (!queue.length) waiting.delete(card);
        resolve(false);
      };
      signal?.addEventListener("abort", leave, { once: true });
      const queue = waiting.get(card);
      if (queue) queue.push(go);
      else waiting.set(card, [go]);
      pump();
    });

  return {
    async run(command: string, cwd: string, { card, limitMs = timeoutMs, signal }: RunOptions): Promise<RunResult> {
      if (!(await turn(card, signal))) return STOPPED;
      try {
        if (signal?.aborted) return STOPPED;
        const control = limitedRun(command, cwd, limitMs, timers);
        signal?.addEventListener("abort", control.cancel, { once: true });
        active.add(control);
        try {
          return await control.done;
        } finally {
          signal?.removeEventListener("abort", control.cancel);
          active.delete(control);
        }
      } finally {
        holding.delete(card);
        // The card had its turn: its next run waits behind the cards waiting now.
        const queue = waiting.get(card);
        if (queue) {
          waiting.delete(card);
          waiting.set(card, queue);
        }
        pump();
      }
    },
    /** Stops every command running. */
    cancel() {
      for (const control of active) control.cancel();
    },
  };
}

export type CommandRunner = ReturnType<typeof createCommandRunner>;

/** Card `card`'s commands on `runner`: within `config`'s run limit, and stopped by `signal`. */
export const cardRuns =
  (runner: CommandRunner, card: string, config: ProjectConfig, signal: AbortSignal) => (command: string, cwd: string) =>
    runner.run(command, cwd, { card, limitMs: runLimitMs(config), signal });
