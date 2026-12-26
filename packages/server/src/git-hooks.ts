/**
 * The repository's own hooks around a commit Featra builds itself (BUG-99, ADR 0075), run as `git commit` runs them:
 * by `git hook run`, which gives them the checkout's folder, no input, and their output as git's error text. It needs
 * git 2.36: on an older git a commit goes through only where no hook would run. Which hooks there are is found out
 * first, as each git started for one that isn't there costs the user time (Windows).
 */
import { access, constants } from "node:fs/promises";
import { resolve } from "node:path";
import { ApiError } from "./api-error.ts";
import type { Must } from "./card-commit.ts";
import { GitFailure } from "./git-run.ts";

/** The hooks a commit runs, in order. */
const COMMIT_HOOKS = ["pre-commit", "prepare-commit-msg", "commit-msg", "post-commit"] as const;
export type CommitHook = (typeof COMMIT_HOOKS)[number];

export const HOOKS_NEED_GIT = "Saving this runs the project's git hooks, which needs git 2.36 or later.";

export interface Hooks {
  /** The hook files there are, where git looks for them (core.hooksPath too). */
  files: ReadonlySet<CommitHook>;
  /** Whether the settings have hooks of their own (`hook.<name>.command`, git 2.54). */
  configured: boolean;
}

/** The arguments that make a `git rev-parse` print where each commit hook would be, for `hooksAt`. */
export const HOOK_PATHS = COMMIT_HOOKS.flatMap((name) => ["--git-path", `hooks/${name}`]);
export const HOOK_COUNT = COMMIT_HOOKS.length;

/** The hooks a commit in the checkout at `root` runs, given the lines `HOOK_PATHS` printed there. */
export async function hooksAt(root: string, paths: readonly string[], configured: boolean): Promise<Hooks> {
  // A file git may not run is no hook, as for git itself. On Windows every file may, and a hook can be `<name>.exe`.
  const may = (path: string) =>
    access(resolve(root, path), constants.X_OK).then(
      () => true,
      () => false,
    );
  const runs = async (path: string) => (await may(path)) || (process.platform === "win32" && may(`${path}.exe`));
  const there = await Promise.all(paths.map(runs));
  return { files: new Set(COMMIT_HOOKS.filter((_, i) => there[i])), configured };
}

/** Whether a commit runs hook `name`, or may (settings are git's to read). */
export const mayRun = ({ files, configured }: Hooks, name: CommitHook) => configured || files.has(name);

/** Whether the git in use lacks `git hook run`: older than 2.36. A version it can't read counts as one that has it. */
async function tooOld(git: Must, root: string): Promise<boolean> {
  const [, major, minor] = /(\d+)\.(\d+)/.exec((await git(root, ["version"])).stdout) ?? [];
  return major !== undefined && (Number(major) < 2 || (Number(major) === 2 && Number(minor) < 36));
}

/**
 * Runs the repository's hook `name`, if it has one, with `args`, in the checkout at `root`, for the commit whose index
 * `env` names. Throws git's failure, with what the hook said, when it refuses; never run twice.
 */
export async function runHook(
  git: Must,
  root: string,
  hooks: Hooks,
  name: CommitHook,
  { args = [], env = {} }: { args?: readonly string[]; env?: Record<string, string> } = {},
): Promise<void> {
  if (!mayRun(hooks, name)) return;
  const command = ["hook", "run", "--ignore-missing", name, ...(args.length > 0 ? ["--", ...args] : [])];
  const r = await git(root, command, { env: { ...env, GIT_EDITOR: ":" } });
  if (r.code === 0) return;
  if (!(await tooOld(git, root))) throw new GitFailure("git commit", { ...r, code: 1 });
  // Such a git runs no hook from the settings either.
  if (hooks.files.has(name)) throw new ApiError(HOOKS_NEED_GIT);
}
