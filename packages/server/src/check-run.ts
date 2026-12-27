/**
 * Runs one check command (STORY-56): through the platform's shell, as typed, in a worktree. It costs no tokens and never
 * blocks the server. What it printed is kept only as a bounded tail, which is where a failure says why, and a run that
 * takes too long is killed with its children.
 */
import { spawn, spawnSync } from "node:child_process";
import { gitEnv } from "./git-run.ts";

export const OUTPUT_TAIL = 20_000;
export const RUN_TIMEOUT_MS = 10 * 60_000;
/**
 * How long a killed run waits, once its own process has exited, for its output pipes to close: the last of what it
 * printed may still be on its way. A process that escaped the kill can hold them for ever (BUG-80).
 */
export const CLOSE_GRACE_MS = 300;

export interface RunResult {
  /** The exit code; null when the command was killed or could not start. */
  code: number | null;
  /** The end of what it printed, without colour codes. */
  output: string;
  timedOut: boolean;
}

export interface RunControl {
  /** Kills the run (the app is closing). */
  cancel: () => void;
  done: Promise<RunResult>;
  /** The end of what it printed so far, as `done`'s: what a long-running command (a dev server) has said. */
  output: () => string;
}

// ESC [ ... letter: colour and cursor codes, which a card cannot show.
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]*[A-Za-z]`, "g");

export const tail = (text: string, max = OUTPUT_TAIL) => (text.length > max ? `...${text.slice(-max)}` : text);

/** Kills process `pid` with its children: on Windows its tree, elsewhere the group it leads. */
export function killTree(pid: number | undefined) {
  if (pid === undefined) return;
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
  else {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      /* already gone */
    }
  }
}

/** Runs `command` in `cwd` with `env` added; with `timeoutMs` null it runs until it ends or is cancelled. */
export function runCommand(
  command: string,
  cwd: string,
  timeoutMs: number | null = RUN_TIMEOUT_MS,
  env: Readonly<Record<string, string>> = {},
): RunControl {
  let output = "";
  let timedOut = false;
  const child = spawn(command, {
    cwd,
    env: { ...gitEnv(), CI: "true", FORCE_COLOR: "0", ...env },
    shell: true,
    windowsHide: true,
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"],
  });
  // Decoded as a stream, so a character split across two chunks is not broken.
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  const take = (chunk: string) => {
    output = tail(output + chunk, OUTPUT_TAIL * 2);
  };
  child.stdout.on("data", take);
  child.stderr.on("data", take);
  const current = () => tail(output.replace(ANSI, ""));
  // Set at once: a promise runs its executor as it is made.
  let settle: ((result: RunResult) => void) | undefined;
  const done = new Promise<RunResult>((resolve) => {
    settle = resolve;
  });
  let timer: NodeJS.Timeout | undefined;
  let grace: NodeJS.Timeout | undefined;
  let ended = false;
  const end = (code: number | null) => {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    clearTimeout(grace);
    // A process that escaped the kill may still hold the pipes: let go of them (BUG-80).
    child.stdout.destroy();
    child.stderr.destroy();
    settle?.({ code, output: current(), timedOut });
  };
  /** The command's own process's exit code once it has exited; undefined while it runs. */
  let exited: number | null | undefined;
  let killed = false;
  /** A killed run whose own process is gone ends when its pipes close, or after a short grace if they never do. */
  const endSoon = (code: number | null) => {
    grace ??= setTimeout(() => end(code), CLOSE_GRACE_MS);
  };
  /**
   * Kills the command with its children, and the run ends once the command's own process is gone, at most
   * `CLOSE_GRACE_MS` later. It doesn't wait for the output pipes to close: a process that escaped the kill (a daemon
   * that inherited them, out of the tree or the process group) could hold them, and the run, for ever (BUG-80).
   */
  const stop = () => {
    if (ended) return;
    killed = true;
    // On Windows an exited process's id may be another's now, and its tree can't be found anyway.
    if (exited === undefined || process.platform !== "win32") killTree(child.pid);
    if (exited !== undefined) endSoon(exited);
  };
  if (timeoutMs !== null) {
    timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs);
  }
  child.on("error", (err) => {
    output += `${err.message}\n`;
    end(null);
  });
  child.on("exit", (code) => {
    exited = code;
    if (killed) endSoon(code);
  });
  // The run ends once all its output is read: when every holder of the pipes has let go.
  child.on("close", (code) => end(code));
  return { cancel: stop, done, output: current };
}
