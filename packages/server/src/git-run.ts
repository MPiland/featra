import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { join, resolve as resolvePath } from "node:path";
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
 * tests), they would make every folder look like that repository, so the server never passes them on. `GIT_CONFIG`
 * makes `git config` read one other file, so a repository's own settings would go unseen (BUG-98).
 */
const REPO_OVERRIDES = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_PREFIX",
  "GIT_CONFIG",
];

/**
 * What keeps a git that Featra runs by itself from asking anyone anything: no prompt, no sign-in window (Git Credential
 * Manager's, or an askpass program's). It then fails, and says why.
 */
export const NO_PROMPTS = {
  GIT_TERMINAL_PROMPT: "0",
  GCM_INTERACTIVE: "never",
  // Set and empty, it also keeps git from the programs `core.askPass` and `SSH_ASKPASS` name.
  GIT_ASKPASS: "",
  SSH_ASKPASS_REQUIRE: "never",
} as const;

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

/** What the user is told when the folder git was to run in isn't there, as when its worktree was removed. */
export const folderGone = (dir: string) => `${dir} is gone.`;

/** Why git couldn't start in `dir`: the folder is gone, git isn't installed (the system says ENOENT for both), or another error. */
export const spawnError = (e: Error, dir: string) =>
  isRecord(e) && e.code === "ENOENT" ? new Error(existsSync(dir) ? GIT_MISSING : folderGone(dir)) : e;

const MAX_OUTPUT = 64 * 1024 * 1024;

export interface GitOptions {
  /** Variables added to the environment (a temporary `GIT_INDEX_FILE`, for plumbing that mustn't touch the real index). */
  env?: Record<string, string>;
  /** Text written to git's standard input. */
  input?: string | Buffer;
  /** Ends git when it aborts; the run then rejects. */
  signal?: AbortSignal;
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
/**
 * A lock file git couldn't create, as git names it in every language: quoted, by its full path ("Unable to create
 * '/repo/.git/index.lock': File exists"). A file a merge lists, or a pathspec, is relative (`yarn.lock`), so it doesn't
 * count. A command that runs a hook before it writes counts only `lockedOut` (`HOOKED`), and a `worktree add` isn't
 * run again once its post-checkout hook has run (`mayRunAgain`); other writes' stderr is read whole, a
 * reference-transaction hook's output included.
 */
const LOCK_TAKEN = /['‘"“«]\s?(?:[A-Za-z]:)?[/\\][^'’"”»\n]*\.lock\s?['’"”»]/;
/**
 * A file Windows (or another process) still holds as git renames, writes or removes it (PR #140): the system's reason
 * that ends git's own line, never a word inside a path or a file list.
 */
const FILE_HELD =
  /: (?:Permission denied|Device or resource busy|Directory not empty|[^\n]*being used by another process\.?)[ \t\r]*$/m;
/** A file git may not write: held for a moment on Windows, or not the user's to write. Waited for, not said as busy. */
const DENIED = /: Permission denied[ \t\r]*$/m;
/** What git says when a ref isn't at the commit it was to move from: that is final. */
const MOVED = /but expected|reference already exists/i;

/**
 * A file of a worktree's registration that git couldn't read, as it names it in every language: its path, then the
 * system's reason after a colon. Some put words of their own between the two, as Turkish and Japanese do.
 */
const REGISTRATION_UNREAD = /worktrees[/\\][^/\\\n]+[/\\](?:commondir|locked)(?![\w./\\-])[^\n]*: /;

/** Where the git command in `args` is, after any `-c <key=value>` and `-C <dir>`. */
function commandAt(args: readonly string[]): number {
  let at = 0;
  while (args[at] === "-c" || args[at] === "-C") at += 2;
  return at;
}

/** The git command in `args`. */
const commandOf = (args: readonly string[]): string => args[commandAt(args)] ?? "";

/** Git's own words, in English, once a `worktree remove` has begun deleting and met something it can't delete. */
export const FAILED_TO_DELETE = /^error: failed to delete /m;

/** Whether `git <args>`, failed as `r`, is a `worktree remove` that had begun deleting. */
const beganDeleting = (args: readonly string[], r: Run) =>
  commandOf(args) === "worktree" && FAILED_TO_DELETE.test(r.stderr);

/** Whether `git <args>` runs a hook before it writes. */
const hookFirst = (args: readonly string[]) =>
  HOOKED.has(commandOf(args)) || (commandOf(args) === "merge" && !args.includes("--ff-only"));

/**
 * Whether `git <args>` failed only because another process holds something it needs, having changed nothing, so it can
 * run again (BUG-34). It counts a held lock in git's own words on any line (a ref's delete exits 1, and `worktree add`
 * says what it prepares first), or a file Windows still holds. A command that runs a hook first counts only git's own
 * fatal lock failure (`lockedOut`), so its hooks never run twice; a ref that moved never counts, nor does a
 * `worktree remove` that began deleting: run again it would delete whatever is at that path by then (`removeWorktree`
 * finishes it, BUG-90). (`runPatiently` also never runs a `worktree add` again once it made the worktree, whose
 * post-checkout hook has then run.)
 */
export function lockHeld(args: readonly string[], r: Run): boolean {
  if (r.code === 0 || MOVED.test(r.stderr)) return false;
  if (beganDeleting(args, r)) return false;
  if (hookFirst(args)) return lockedOut(r);
  return LOCK_TAKEN.test(r.stderr) || (!REMOTE.has(commandOf(args)) && FILE_HELD.test(r.stderr));
}

/**
 * Whether `git <args>` failed on a worktree's registration that is only half there (BUG-108). Every git that lists the
 * worktrees reads each registration, and fails as a whole when it catches another git making or removing one: it makes
 * `commondir` and then writes it, and takes `locked` away at the end. A moment later the registration is whole or gone,
 * so it can run again, but never a command whose hook's own git may have said it. It isn't `lockHeld`: one that stays
 * half there, as after a crash, is broken, not busy, and git's own words name it.
 */
export function halfRegistered(args: readonly string[], r: Run): boolean {
  if (r.code === 0 || beganDeleting(args, r) || hookFirst(args) || commandOf(args) === "push") return false;
  return namesRegistration(r.stderr);
}

/** Whether `text` has git's words on a registration it couldn't read, which name it. */
export const namesRegistration = (text: string): boolean => REGISTRATION_UNREAD.test(text);

/**
 * Whether `err` is a git that failed on a registration that was still half there after Featra waited for it, as after a
 * crash: running it again at once only waits as long once more (BUG-111).
 */
export const brokenRegistration = (err: unknown): boolean =>
  err instanceof GitFailure && namesRegistration(err.run.stderr);

/**
 * Whether `git <args>`, failed as `r` after Featra waited, is said as `GIT_BUSY`: another process held what it needed
 * (`lockHeld`), and git wasn't refused a file, which may be no one's to write (an ACL), so git's own words say that.
 */
export const saysBusy = (args: readonly string[], r: Run): boolean => lockHeld(args, r) && !DENIED.test(r.stderr);

/** `saysBusy`, for a `git <args>` run in `dir`: not for a `worktree add` whose worktree is there (`mayRunAgain`). */
export const saysBusyIn = async (dir: string, args: readonly string[], r: Run): Promise<boolean> =>
  saysBusy(args, r) && (await mayRunAgain(dir, args, r));

/** The folder `git worktree add [<options>] <path> …` makes, from `dir`; null for any other command. */
function worktreeAdded(dir: string, args: readonly string[]): string | null {
  let at = commandAt(args);
  if (args[at] !== "worktree" || args[at + 1] !== "add") return null;
  for (at += 2; at < args.length; at++) {
    const arg = args[at] ?? "";
    if (arg === "-b" || arg === "-B" || arg === "--reason") at++;
    else if (!arg.startsWith("-")) return resolvePath(dir, arg);
  }
  return null;
}

/**
 * Whether `git <args>` may run again after failing as a held lock or on a half-made registration: not a `worktree add`
 * whose worktree is there (its `.git` written), since its post-checkout hook has run and may have said it, not git.
 */
export async function mayRunAgain(dir: string, args: readonly string[], r: Run): Promise<boolean> {
  if (!lockHeld(args, r) && !halfRegistered(args, r)) return false;
  const folder = worktreeAdded(dir, args);
  return (
    folder === null ||
    !(await stat(join(folder, ".git")).then(
      () => true,
      () => false,
    ))
  );
}

/**
 * Runs `git <args>` in `dir` through `run`, and while it fails because another process holds a lock or file it needs
 * (`lockHeld`), or a worktree's registration is half there (`halfRegistered`), tries again after each of `waits`. Any
 * git that refreshes the index, `git status` in an editor or a terminal included, holds `index.lock` for a moment,
 * every ref write holds its ref's lock, and git refuses at once rather than wait (BUG-31, BUG-34). Every git Featra runs
 * that writes the index or a ref, or lists the worktrees, goes through here.
 */
export async function runPatiently(
  run: (dir: string, args: string[]) => Promise<Run>,
  dir: string,
  args: string[],
  waits: readonly number[] = LOCK_WAITS,
): Promise<Run> {
  let r = await run(dir, args);
  for (const ms of waits) {
    if (!(await mayRunAgain(dir, args, r))) return r;
    await new Promise((resolve) => setTimeout(resolve, ms));
    r = await run(dir, args);
  }
  return r;
}

/** `git worktree list --porcelain` in `dir`, which waits for a registration that is half there (BUG-108). */
export const listWorktrees = (run: (dir: string, args: string[]) => Promise<Run>, dir: string): Promise<Run> =>
  runPatiently(run, dir, ["worktree", "list", "--porcelain"]);

/** What `listWorktrees` prints; throws when git fails. */
export async function mustListWorktrees(...of: Parameters<typeof listWorktrees>): Promise<string> {
  const r = await listWorktrees(...of);
  if (r.code !== 0) throw failed("git worktree", r);
  return r.stdout;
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

/**
 * A git write another process kept a lock from for as long as Featra waited: said as `GIT_BUSY` (BUG-34), with git's
 * own words kept as `detail` for the log.
 */
export class GitBusy extends GitFailure {
  readonly detail: string;
  constructor(what: string, run: Run) {
    super(what, run);
    this.detail = this.message;
    this.message = GIT_BUSY;
  }
}

/** What the log is told behind a `GitBusy` (git's own words); undefined for any other error. */
export const busyDetail = (err: unknown): string | undefined => (err instanceof GitBusy ? err.detail : undefined);

/**
 * The failure of `git <args>`, which ended as `r`: `GitBusy` when another process held what it needed (`busy`, as
 * `saysBusy` says unless the caller looked further, as `mustMove` does at a worktree it may have made).
 */
export const failedRun = (args: readonly string[], r: Run, busy = saysBusy(args, r)): GitFailure =>
  busy ? new GitBusy(`git ${commandOf(args)}`, r) : failed(`git ${commandOf(args)}`, r);

/** Runs `git <args>` in `dir`. A non-zero exit resolves (callers decide); a git that can't start rejects. */
export function runGit(command: string, dir: string, args: string[], options: GitOptions = {}): Promise<Run> {
  return new Promise<Run>((resolve, reject) => {
    const child = execFile(
      command,
      args,
      {
        cwd: dir,
        env: { ...gitEnv(), ...options.env },
        windowsHide: true,
        maxBuffer: MAX_OUTPUT,
        signal: options.signal,
      },
      (err, stdout, stderr) => {
        if (err && typeof err.code !== "number") return reject(spawnError(err, dir));
        resolve({ code: typeof err?.code === "number" ? err.code : 0, stdout, stderr });
      },
    );
    // A git that ends early, or never starts, breaks its pipes: the run's own end says so, and unheard they'd crash.
    for (const pipe of [child.stdin, child.stdout, child.stderr]) pipe?.on("error", () => {});
    if (options.input !== undefined) child.stdin?.end(options.input);
  });
}
