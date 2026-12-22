import { type ChildProcess, execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/**
 * Playwright's close of an Electron app, timed (BUG-84). Playwright's own close has no time limit: it asks the app to
 * quit, then waits for the app's process to close, that is to exit and for every process holding its stdout and
 * stderr pipes to let go of them. A close that never comes holds the test until its timeout, and the worker after it.
 * Here a close not over after `CLOSE_MS` is looked into (is the app's main process still answering, and what is it
 * waiting on; its threads' stacks), then the app's processes are ended and the close fails, saying where it stuck.
 */

export const CLOSE_MS = 15_000;
/** How long Playwright's close has to finish once the app's processes were ended. */
const KILLED_MS = 5_000;
/** How long a hung app's main process has to answer. */
const PROBE_MS = 3_000;

export type CloseOutcome =
  | { kind: "closed" }
  | { kind: "failed"; error: unknown }
  /**
   * No answer from Playwright's close in time. `exited`: the app's own process had gone by then; `held`: the processes
   * still in its process group, which Electron started and which hold its output (macOS and Linux); `main`: what its
   * main process answered (what it waits on), or the error asking it met, if it answered in time; `stacks`: the file
   * its threads' stacks were written to, if they could be, else `noStacks`, why not; `states`: each still-running
   * process's state and parent, as `ps` gives them (a zombie, `Z`, is one its parent hasn't reaped), else `noStates`,
   * why not.
   */
  | {
      kind: "hung";
      exited: boolean;
      held: string[];
      main?: Answer;
      stacks?: string;
      noStacks?: string;
      states?: string[];
      noStates?: string;
    };

/** A hung app's main process's answer: what it is waiting on, or the error asking it met. */
export type Answer = string | { error: string };

/** The platform calls a close makes on the app's processes; tests stand in for them. */
export interface AppProcesses {
  /** The processes in the process group `pid` leads, as `<pid> <program> [--type=…]`. */
  group: (pid: number) => string[];
  /** Writes the stacks of `pid`'s threads to `path`: true, or why they couldn't be read (false: not said). */
  stacks: (pid: number, path: string) => boolean | string;
  /**
   * Each process of the group `pgid` leads, as `<pid> <state>, parent <ppid>` (macOS and Linux), or why `ps`
   * failed.
   */
  states?: (pgid: number) => string[] | string;
  /** Ends the app's process and every process it started, at once. `held`: what `group` found still in its group. */
  end: (proc: ChildProcess, held: readonly string[]) => void;
}

/** What a hung close looks into before it ends the app. */
export interface Looks {
  /** Asks the app's main process what it is waiting on; `signal` aborts once the answer is too late. */
  probe?: (signal: AbortSignal) => Promise<string>;
  /** Where the app's threads' stacks are written. */
  stacksPath?: string;
}

const gone = (proc: ChildProcess) => proc.exitCode !== null || proc.signalCode !== null;

/** `<pid> <program> [--type=…]`: a process's program file and, for an Electron helper, which one it is. */
export function shortProcess(pid: string, args: string): string {
  const program = /^(.*?)(?= --|$)/.exec(args)?.[1] ?? args;
  const type = / (--type=\S+)/.exec(args)?.[1];
  return [pid, program.split("/").at(-1), type].filter(Boolean).join(" ");
}

/**
 * Playwright starts Electron as the leader of a process group of its own, on macOS and Linux, so the group is the app
 * and what it started (its GPU, renderer, utility and crash handler processes, which share its stdout and stderr).
 */
function group(pid: number): string[] {
  if (process.platform === "win32") return [];
  try {
    const out = execFileSync("ps", ["-A", "-o", "pid=,pgid=,args="], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    return groupIn(out, pid);
  } catch {
    return [];
  }
}

/** The processes of process group `pgid` in `ps -A -o pid=,pgid=,args=` output, as `shortProcess` names them. */
export function groupIn(ps: string, pgid: number): string[] {
  return ps.split("\n").flatMap((line) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    return m && Number(m[2]) === pgid ? [shortProcess(m[1]!, m[3]!)] : [];
  });
}

/**
 * The processes of process group `pgid` in `ps -A -o pid=,ppid=,pgid=,stat=` output, as
 * `<pid> <state>, parent <ppid>`.
 */
export function statesIn(ps: string, pgid: number): string[] {
  return ps.split("\n").flatMap((line) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\S+)/.exec(line);
    return m && Number(m[3]) === pgid ? [`${m[1]} ${m[4]}, parent ${m[2]}`] : [];
  });
}

function states(pgid: number): string[] | string {
  if (process.platform === "win32") return [];
  try {
    const ps = execFileSync("ps", ["-A", "-o", "pid=,ppid=,pgid=,stat="], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return statesIn(ps, pgid);
  } catch (err) {
    return stacksError(err, "ps");
  }
}

const SAMPLE_MS = 15_000;

/** Why reading the stacks failed, from the error `execFileSync` threw: it timed out, or what the tool said. */
export function stacksError(err: unknown, tool: string): string {
  const e = err as { code?: string; stderr?: string | Buffer; message?: string };
  if (e.code === "ETIMEDOUT") return `${tool} didn't finish within ${SAMPLE_MS / 1000} s`;
  const said = String(e.stderr ?? "")
    .trim()
    .split("\n")[0];
  return `${tool} failed: ${said || (e.message ?? String(err)).split("\n")[0]}`;
}

/** macOS: `sample`, every thread's native stack. Linux: each thread's name, state and the kernel call it waits in. */
function stacks(pid: number, path: string): true | string {
  try {
    mkdirSync(dirname(path), { recursive: true });
  } catch (err) {
    return stacksError(err, "making its folder");
  }
  if (process.platform === "darwin") {
    try {
      const args = [String(pid), "2", "-mayDie", "-file", path];
      execFileSync("sample", args, { stdio: ["ignore", "ignore", "pipe"], timeout: SAMPLE_MS });
      return true;
    } catch (err) {
      return stacksError(err, "sample");
    }
  }
  if (process.platform !== "linux") return `not read on ${process.platform}`;
  try {
    const task = `/proc/${pid}/task`;
    const lines = readdirSync(task).map((tid) => {
      // A thread can end while it is read: it is named, and the others still are.
      try {
        const read = (f: string) => readFileSync(join(task, tid, f), "utf8").trim();
        const state = /\) (\S)/.exec(read("stat"))?.[1];
        return `${tid} ${read("comm")} state=${state} wchan=${read("wchan")}`;
      } catch {
        return `${tid} gone`;
      }
    });
    writeFileSync(path, `${lines.join("\n")}\n`);
    return true;
  } catch (err) {
    return stacksError(err, "/proc");
  }
}
/** The OS calls that end processes; tests stand in for them. */
export interface Killer {
  platform: string;
  /** `taskkill /pid <pid> /t /f`: the process and its tree. */
  taskkill: (pid: number) => void;
  /** SIGKILL to every process in group `pgid`. */
  killGroup: (pgid: number) => void;
}

const KILLER: Killer = {
  platform: process.platform,
  taskkill: (pid) => void execFileSync("taskkill", ["/pid", String(pid), "/t", "/f"], { stdio: "ignore" }),
  killGroup: (pgid) => process.kill(-pgid, "SIGKILL"),
};

/**
 * Ends the app at once: on Windows its process tree (Electron's GPU, renderer and utility processes); elsewhere its
 * process group, with SIGKILL, since Electron takes SIGTERM as a quit, which is what didn't finish. Once the app's own
 * process has exited its pid may be another process's: Windows then ends nothing (its tree can't be told apart), and
 * elsewhere the group is ended only while `held` shows processes still in it (a group id in use isn't reused).
 */
export function endApp(proc: ChildProcess, held: readonly string[], os: Killer = KILLER): void {
  const exited = gone(proc);
  const pid = proc.pid;
  if (pid === undefined) {
    if (!exited) proc.kill("SIGKILL");
    return;
  }
  try {
    if (os.platform === "win32") {
      if (exited) return;
      os.taskkill(pid);
    } else {
      if (exited && held.length === 0) return;
      os.killGroup(pid);
    }
    return;
  } catch {
    // Already gone, or refused: fall back to the main process.
  }
  if (!gone(proc)) proc.kill("SIGKILL");
}

const SYSTEM: AppProcesses = { group, stacks, states, end: (proc, held) => endApp(proc, held) };

/** Resolves with `promise`'s value, or `fallback` after `ms`. */
function within<T>(promise: Promise<T>, ms: number, fallback: () => T): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback()), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** What is known of a hung app before it is ended. */
async function look(proc: ChildProcess, os: AppProcesses, { probe, stacksPath }: Looks): Promise<CloseOutcome> {
  const exited = gone(proc);
  const pid = proc.pid;
  const held = pid === undefined ? [] : os.group(pid);
  const asked = new AbortController();
  const main =
    exited || !probe
      ? undefined
      : await within<Answer | undefined>(
          probe(asked.signal).catch((err: unknown): Answer => ({ error: String(err).split("\n")[0] ?? "" })),
          PROBE_MS,
          () => {
            asked.abort();
            return undefined;
          },
        );
  const read = !exited && pid !== undefined && stacksPath ? os.stacks(pid, stacksPath) : undefined;
  const left = held.length > 0 && pid !== undefined ? (os.states?.(pid) ?? []) : [];
  const listed = typeof left === "string" ? [] : left;
  return {
    kind: "hung",
    exited,
    held,
    main,
    stacks: read === true ? stacksPath : undefined,
    noStacks: typeof read === "string" ? read : undefined,
    states: listed.length > 0 ? listed : undefined,
    noStates: typeof left === "string" ? left : undefined,
  };
}

/**
 * Runs `close` (Playwright's) for the app whose process is `proc`. One that neither finishes nor fails within `ms` is
 * `hung`: it is looked into, what is left of the app is ended, and Playwright's close given time to finish. One that
 * fails with the app still running has it ended too.
 */
export async function closeWithin(
  close: () => Promise<void>,
  proc: ChildProcess,
  { ms = CLOSE_MS, os = SYSTEM, ...looks }: { ms?: number; os?: AppProcesses } & Looks = {},
): Promise<CloseOutcome> {
  const closed = close().then(
    (): CloseOutcome => ({ kind: "closed" }),
    (error: unknown): CloseOutcome => ({ kind: "failed", error }),
  );
  const late = Symbol("late");
  const first = await within<CloseOutcome | typeof late>(closed, ms, () => late);
  const outcome = first === late ? await look(proc, os, looks) : first;
  if (outcome.kind === "hung" || (outcome.kind === "failed" && !gone(proc))) {
    os.end(proc, outcome.kind === "hung" ? outcome.held : []);
    await within(closed, KILLED_MS, () => outcome);
  }
  return outcome;
}

/** What a hung close says: where it stuck, by the app's processes and the last line of its log. */
export function hungMessage(
  outcome: { exited: boolean; held: string[]; main?: Answer; noStacks?: string; states?: string[]; noStates?: string },
  lastLogLine: string | undefined,
  ms = CLOSE_MS,
): string {
  const where = outcome.exited
    ? "its process had exited, but Playwright's close was still waiting for its output to close"
    : "its process was still running";
  const log = lastLogLine === undefined ? "it kept no log" : `its log ends with "${lastLogLine}"`;
  const main = outcome.exited
    ? ""
    : outcome.main === undefined
      ? `; its main process didn't answer within ${PROBE_MS / 1000} s`
      : typeof outcome.main === "string"
        ? `; its main process answered, waiting on: ${outcome.main}`
        : `; asking its main process failed: ${outcome.main.error}`;
  const noStacks = outcome.noStacks ? `; its threads' stacks couldn't be read: ${outcome.noStacks}` : "";
  const held = outcome.held.length > 0 ? ` Still in its process group: ${outcome.held.join("; ")}.` : "";
  const left = outcome.states ? ` Their states: ${outcome.states.join("; ")}.` : "";
  const noStates = outcome.noStates ? ` Their states couldn't be read: ${outcome.noStates}.` : "";
  const stuck = `The app didn't close within ${ms / 1000} s, so it was ended: ${where}; ${log}`;
  return `${stuck}${main}${noStacks}.${held}${left}${noStates}`;
}
