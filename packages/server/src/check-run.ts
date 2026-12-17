/**
 * Runs one check command (STORY-56): through the platform's shell, as typed, in a worktree. It costs no tokens and never
 * blocks the server. What it printed is kept only as a bounded tail, which is where a failure says why, and a run that
 * takes too long is killed with its children.
 */
import { spawn, spawnSync } from "node:child_process";
import { gitEnv } from "./git-run.ts";

export const OUTPUT_TAIL = 20_000;
export const RUN_TIMEOUT_MS = 10 * 60_000;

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

function kill(pid: number | undefined) {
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
  // Set at once: a promise runs its executor as it is made.
  let settle: ((result: RunResult) => void) | undefined;
  const done = new Promise<RunResult>((resolve) => {
    settle = resolve;
  });
  let timer: NodeJS.Timeout | undefined;
  let ended = false;
  const end = (code: number | null) => {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    // A process that escaped the kill may still hold the pipes: let go of them (BUG-80).
    child.stdout.destroy();
    child.stderr.destroy();
    settle?.({ code, output: tail(output.replace(ANSI, "")), timedOut });
  };
  /** The command's own process's exit code once it has exited; undefined while it runs. */
  let exited: number | null | undefined;
  let killed = false;
  /**
   * Kills the command with its children, and the run ends as soon as the command's own process is gone. It doesn't
   * wait for the output pipes to close: a process that escaped the kill (a daemon that inherited them, out of the tree
   * or the process group) could hold them, and the run, for ever (BUG-80).
   */
  const stop = () => {
    killed = true;
    kill(child.pid);
    if (exited !== undefined) end(exited);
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
    if (killed) end(code);
  });
  // Not killed, the run ends once all its output is read: when every holder of the pipes has let go.
  child.on("close", (code) => end(code));
  return { cancel: stop, done, output: () => tail(output.replace(ANSI, "")) };
}
