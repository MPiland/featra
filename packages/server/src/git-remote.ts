/**
 * A git that reaches a remote and can be stopped (BUG-97): a push can wait for ever, on the network or in the project's
 * own pre-push hook. Stopped, or past its time, it is killed with its children, so nothing is sent afterwards, and the
 * run ends once git is gone.
 */
import { spawn } from "node:child_process";
import { killTree } from "./check-run.ts";
import { gitEnv, NO_PROMPTS, spawnError, type Run } from "./git-run.ts";

export interface RemoteLimits {
  /** How long the remote has to say what it has, in ms. */
  askMs: number;
  /** How long a push may take, in ms: the project's pre-push hook runs in it. */
  pushMs: number;
}

/** The limits of what opens a PR: a pre-push hook may run the project's whole test suite. */
export const OPENING_LIMITS: RemoteLimits = { askMs: 60_000, pushMs: 30 * 60_000 };

export interface RemoteOptions {
  /** Kills git when it aborts. */
  signal: AbortSignal;
  limits: RemoteLimits;
  /** Whether git may ask the user something, such as to sign in: not in what Featra sends by itself (`NO_PROMPTS`). */
  prompts: boolean;
}

/** How what git says begins when it was killed for taking too long: Featra's own words, not git's. */
export const TOOK_TOO_LONG = "it took more than ";

const said = (ms: number) => (ms < 60_000 ? `${ms} ms` : ms === 60_000 ? "a minute" : `${ms / 60_000} minutes`);

/** Runs `git <args>` in `dir`. A stopped one, or one past its time, resolves as failed; one that can't start rejects. */
export function runRemote(command: string, dir: string, args: string[], options: RemoteOptions): Promise<Run> {
  const { signal, limits, prompts } = options;
  return new Promise<Run>((resolve, reject) => {
    const stopped: Run = { code: 1, stdout: "", stderr: "" };
    if (signal.aborted) return resolve(stopped);
    const child = spawn(command, args, {
      cwd: dir,
      env: { ...gitEnv(), ...(prompts ? {} : NO_PROMPTS) },
      windowsHide: true,
      // The leader of its own group, so its children are killed with it (`killTree`).
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const printed = { stdout: "", stderr: "" };
    for (const name of ["stdout", "stderr"] as const) {
      child[name].setEncoding("utf8").on("data", (text: string) => void (printed[name] += text));
    }
    let ended: Run | null = null;
    let exited = false;
    let timer: NodeJS.Timeout | undefined;
    const settle = (how: () => void) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      child.stdout.destroy();
      child.stderr.destroy();
      how();
    };
    const end = (as: Run) => {
      ended ??= as;
      // On Windows an exited process's id may be another's now. A child it left holds the pipes; they are let go.
      if (exited && process.platform === "win32") return settle(() => resolve(as));
      killTree(child.pid);
      if (exited) settle(() => resolve(as));
    };
    const stop = () => end(stopped);
    signal.addEventListener("abort", stop, { once: true });
    const ms = args[0] === "push" ? limits.pushMs : limits.askMs;
    timer = setTimeout(() => end({ ...stopped, stderr: `${TOOK_TOO_LONG}${said(ms)}.` }), ms);
    child.on("error", (err) => settle(() => reject(spawnError(err, dir))));
    child.on("exit", () => {
      exited = true;
      if (ended !== null) settle(() => resolve(ended ?? stopped));
    });
    child.on("close", (code) => settle(() => resolve(ended ?? { code: code ?? 1, ...printed })));
  });
}
