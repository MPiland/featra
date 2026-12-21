import { execFile } from "node:child_process";
import { isRecord } from "@featra/work-format";

/** What one git command printed and how it ended. */
export interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

export const GIT_MISSING = "Git isn't installed or isn't on the PATH. Install Git, then try again.";

/**
 * Variables git sets for hooks and that point it at another repository. Inherited (the pre-commit hook runs the
 * tests), they would make every folder look like that repository, so the server never passes them on.
 */
const REPO_OVERRIDES = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_PREFIX",
];

export function gitEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of REPO_OVERRIDES) delete env[key];
  return env;
}

/** A git command that failed, with what it printed: whether another git held its lock can decide what the user is told. */
export class GitFailure extends Error {
  readonly run: Run;
  constructor(what: string, run: Run) {
    super(`${what} failed: ${run.stderr.trim() || `exit code ${run.code}`}`);
    this.run = run;
  }
}

export const failed = (what: string, r: Run) => new GitFailure(what, r);

/** Why git couldn't start: not installed, or another error. */
export const spawnError = (e: Error) => (isRecord(e) && e.code === "ENOENT" ? new Error(GIT_MISSING) : e);

const MAX_OUTPUT = 64 * 1024 * 1024;

export interface GitOptions {
  /** Variables added to the environment (a temporary `GIT_INDEX_FILE`, for plumbing that mustn't touch the real index). */
  env?: Record<string, string>;
  /** Text written to git's standard input. */
  input?: string;
}

/** A lock file named in quotes, as git's "Unable to create '….lock'" does in every language it speaks. */
const LOCK_NAMED = /\.lock['’"”»]/;

/**
 * Whether git stopped because another git process holds a lock it needs, such as the index's (BUG-31): its fatal exit
 * (128) with a lock file named on the first line. Matched without words, since git's messages are translated; only the
 * first line, so a hook whose own git was locked out (a commit's pre-commit) doesn't count, and isn't run again.
 */
export function lockedOut(r: Run): boolean {
  return r.code === 128 && LOCK_NAMED.test(r.stderr.split("\n", 1)[0] ?? "");
}

/** How long a file another process still holds is waited for: briefly, as Node's `rm` retries (PR #140). */
export const BUSY_RETRY = { maxRetries: 20, retryDelay: 100 } as const;

/** The waits before each new try while another git holds a lock: one run, then 20 more 100 ms apart (BUG-34). */
export const LOCK_WAITS: readonly number[] = Array.from({ length: BUSY_RETRY.maxRetries }, () => BUSY_RETRY.retryDelay);

/** What the user is told when another git kept a lock Featra needed for as long as Featra waited (BUG-34). */
export const GIT_BUSY = "Git is busy. Try again in a moment.";

/** Commands that run a hook before they write: a lock named in the hook's own output isn't theirs (BUG-31). */
const HOOKED = new Set(["commit", "am", "rebase", "cherry-pick", "revert"]);
/** Commands that reach a remote, whose "Permission denied" is the server's refusal, not a file held here. */
const REMOTE = new Set(["fetch", "pull", "push"]);
/** What git says when Windows (or another process) still holds a file it renames, writes or removes (PR #140). */
const FILE_HELD = /unable to (?:rename|write|append)|permission denied|busy|being used by another process|not empty/i;
/** What git says when a ref isn't at the commit it was to move from: that is final. */
const MOVED = /but expected|reference already exists/i;

/** The git command in `args`, after any `-c <key=value>` and `-C <dir>`. */
function commandOf(args: readonly string[]): string {
  let at = 0;
  while (args[at] === "-c" || args[at] === "-C") at += 2;
  return args[at] ?? "";
}

/**
 * Whether `git <args>` failed only because another process holds something it needs, so it changed nothing and can
 * run again (BUG-34): a lock file named anywhere in what it printed (a ref's delete exits 1, and `worktree add` says what
 * it prepares first), or a file Windows still holds. A command that runs a hook first counts only git's own fatal lock
 * failure (`lockedOut`), so its hooks never run twice; a ref that moved never counts.
 */
export function lockHeld(args: readonly string[], r: Run): boolean {
  if (r.code === 0 || MOVED.test(r.stderr)) return false;
  const command = commandOf(args);
  if (HOOKED.has(command) || (command === "merge" && !args.includes("--ff-only"))) return lockedOut(r);
  return LOCK_NAMED.test(r.stderr) || (!REMOTE.has(command) && FILE_HELD.test(r.stderr));
}

/**
 * Runs `git <args>` in `dir` through `run`, and while it fails because another process holds a lock or file it needs
 * (`lockHeld`), tries again after each of `waits`. Any git that refreshes the index, `git status` in an editor or a
 * terminal included, holds `index.lock` for a moment, every ref write holds its ref's lock, and git refuses at once
 * rather than wait (BUG-31, BUG-34). Every git Featra runs that writes the index or a ref goes through here.
 */
export async function runPatiently(
  run: (dir: string, args: string[]) => Promise<Run>,
  dir: string,
  args: string[],
  waits: readonly number[] = LOCK_WAITS,
): Promise<Run> {
  let r = await run(dir, args);
  for (const ms of waits) {
    if (!lockHeld(args, r)) return r;
    await new Promise((resolve) => setTimeout(resolve, ms));
    r = await run(dir, args);
  }
  return r;
}

/** `runPatiently` with the platform's git, `command`; `run` is how git is run (tests give a fake git). */
export function runGitPatiently(
  command: string,
  dir: string,
  args: string[],
  waits: readonly number[] = LOCK_WAITS,
  run: (command: string, dir: string, args: string[]) => Promise<Run> = runGit,
): Promise<Run> {
  return runPatiently((d, a) => run(command, d, a), dir, args, waits);
}

/** A git write another process kept a lock from for as long as Featra waited: said as `GIT_BUSY` (BUG-34). */
export class GitBusy extends GitFailure {
  constructor(what: string, run: Run) {
    super(what, run);
    this.message = GIT_BUSY;
  }
}

/** The failure of `git <args>`, which ended as `r`: `GitBusy` when another process held what it needed. */
export const failedRun = (args: readonly string[], r: Run): GitFailure =>
  lockHeld(args, r) ? new GitBusy(`git ${commandOf(args)}`, r) : failed(`git ${commandOf(args)}`, r);

/** Runs `git <args>` in `dir`. A non-zero exit resolves (callers decide); a git that can't start rejects. */
export function runGit(command: string, dir: string, args: string[], options: GitOptions = {}): Promise<Run> {
  return new Promise<Run>((resolve, reject) => {
    const child = execFile(
      command,
      args,
      { cwd: dir, env: { ...gitEnv(), ...options.env }, windowsHide: true, maxBuffer: MAX_OUTPUT },
      (err, stdout, stderr) => {
        if (err && isRecord(err) && err.code === "ENOENT") return reject(new Error(GIT_MISSING));
        if (err && typeof err.code !== "number") return reject(err);
        resolve({ code: typeof err?.code === "number" ? err.code : 0, stdout, stderr });
      },
    );
    if (options.input !== undefined) child.stdin?.end(options.input);
  });
}
