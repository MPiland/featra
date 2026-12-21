import { type ChildProcess, execFileSync } from "node:child_process";

/**
 * Playwright's close of an Electron app, timed (BUG-84). Playwright's own close has no time limit: it asks the app to
 * quit, then waits for the app's process to close, that is to exit and for every process holding its stdout and
 * stderr pipes to let go of them. A close that never comes holds the test until its timeout, and the worker after it.
 * Here a close not over after `CLOSE_MS` ends the app's processes and fails, saying where it stuck.
 */

export const CLOSE_MS = 15_000;
/** How long Playwright's close has to finish once the app's processes were ended. */
const KILLED_MS = 5_000;

export type CloseOutcome =
  | { kind: "closed" }
  | { kind: "failed"; error: unknown }
  /**
   * No answer from Playwright's close in time. `exited`: the app's own process had gone by then; `held`: the processes
   * still in its process group, which Electron started and which hold its output (macOS and Linux).
   */
  | { kind: "hung"; exited: boolean; held: string[] };

/** The platform calls a close makes on the app's processes; tests stand in for them. */
export interface AppProcesses {
  /** The processes in the process group `pid` leads, as `<pid> <command line>`. */
  group: (pid: number) => string[];
  /** Ends the app's process and every process it started, at once. */
  end: (proc: ChildProcess) => void;
}

const gone = (proc: ChildProcess) => proc.exitCode !== null || proc.signalCode !== null;

/**
 * Playwright starts Electron as the leader of a process group of its own, on macOS and Linux, so the group is the app
 * and what it started (its GPU, renderer, utility and crash handler processes, which share its stdout and stderr).
 */
function group(pid: number): string[] {
  if (process.platform === "win32") return [];
  try {
    const out = execFileSync("ps", ["-A", "-o", "pid=,pgid=,args="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    return out
      .split("\n")
      .map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line))
      .filter((m): m is RegExpExecArray => m !== null && Number(m[2]) === pid)
      .map(([, p, , args]) => `${p} ${args!.slice(0, 160)}`);
  } catch {
    return [];
  }
}

/**
 * Ends the app at once: on Windows its process tree (Electron's GPU, renderer and utility processes); elsewhere its
 * process group, with SIGKILL, since Electron takes SIGTERM as a quit, which is what didn't finish.
 */
function end(proc: ChildProcess): void {
  if (proc.pid !== undefined) {
    try {
      if (process.platform === "win32") {
        execFileSync("taskkill", ["/pid", String(proc.pid), "/t", "/f"], { stdio: "ignore" });
      } else {
        process.kill(-proc.pid, "SIGKILL");
      }
      return;
    } catch {
      // Already gone, or refused: fall back to the main process.
    }
  }
  if (!gone(proc)) proc.kill("SIGKILL");
}

const SYSTEM: AppProcesses = { group, end };

/** Resolves with `promise`'s value, or `fallback` after `ms`. */
function within<T>(promise: Promise<T>, ms: number, fallback: () => T): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback()), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/**
 * Runs `close` (Playwright's) for the app whose process is `proc`. One that neither finishes nor fails within `ms` is
 * `hung`: what is left of the app is ended, and Playwright's close given time to finish. One that fails with the app
 * still running has it ended too.
 */
export async function closeWithin(
  close: () => Promise<void>,
  proc: ChildProcess,
  { ms = CLOSE_MS, os = SYSTEM }: { ms?: number; os?: AppProcesses } = {},
): Promise<CloseOutcome> {
  const closed = close().then(
    (): CloseOutcome => ({ kind: "closed" }),
    (error: unknown): CloseOutcome => ({ kind: "failed", error }),
  );
  const outcome = await within(closed, ms, (): CloseOutcome => {
    const exited = gone(proc);
    return { kind: "hung", exited, held: proc.pid === undefined ? [] : os.group(proc.pid) };
  });
  if (outcome.kind === "hung" || (outcome.kind === "failed" && !gone(proc))) {
    os.end(proc);
    await within(closed, KILLED_MS, () => outcome);
  }
  return outcome;
}

/** What a hung close says: where it stuck, by the app's processes and the last line of its log. */
export function hungMessage(
  outcome: { exited: boolean; held: string[] },
  lastLogLine: string | undefined,
  ms = CLOSE_MS,
): string {
  const held = outcome.held.length > 0 ? ` Still in its process group: ${outcome.held.join("; ")}.` : "";
  const where = outcome.exited
    ? "its process had exited, but Playwright's close was still waiting for its output to close"
    : "its process was still running";
  const log = lastLogLine === undefined ? "it kept no log" : `its log ends with "${lastLogLine}"`;
  return `The app didn't close within ${ms / 1000} s, so it was ended: ${where}; ${log}.${held}`;
}
