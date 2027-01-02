/**
 * The git commands the Changes pane reads with (STORY-26, ADR 0078). Every one only reads: git is told to take no lock,
 * never to refresh the index, start its file monitor or a diff tool, or fetch, so nothing is written to the repository
 * and no git of an agent's waits for this one.
 */
import { createHash } from "node:crypto";
import { join } from "node:path";
import { FOLDER_CHANGES_MESSAGES, parseRaw, parseRawNumstat, type DiffEntry } from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { isTempFile } from "./atomic-write.ts";
import { heldAmong, type Inside } from "./changes-files.ts";
import type { ChangesTarget } from "./changes-target.ts";
import { gitDirOf, isThere } from "./git-dirs.ts";
import { failed, NO_PROMPTS, runGit, type GitOptions, type Run } from "./git-run.ts";
import { createGit } from "./git.ts";

export type ChangesGit = ReturnType<typeof createChangesGit>;
export type Folder = Extract<ChangesTarget, { kind: "folder" }>;

/** `GIT_OPTIONAL_LOCKS=0` is git's own switch for a reader in the background; the rest keep it from the network. */
const READ_ONLY = { ...NO_PROMPTS, GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1" };
/** Git's file monitor is a process it starts, and writes for, on any read of the index. */
const NO_MONITOR = ["-c", "core.fsmonitor=false"];
/** What a submodule has inside it isn't this folder's change, and asking runs a git in each. */
const DIFF = [
  "--no-renames",
  "--no-ext-diff",
  "--no-textconv",
  "--no-color",
  "--submodule=short",
  "--ignore-submodules=dirty",
];
/** The files, from what git keeps of them; `LIST` also reads each to count its lines. */
const NAMES = ["--raw", "-z", ...DIFF];
export const LIST = ["--numstat", ...NAMES];
export const PATCH = ["-p", "-U3", ...DIFF];

/** The longest list of files that can't be read to leave out by name: a command line has its limits, Windows' lowest. */
const MOST_NAMED = 20_000;

/** A list or a file's lines that can't be made, in words for the pane. */
export class Unreadable extends ApiError {}

/**
 * Pathspecs are patterns; this one is exactly `path`, without what is or was under it as a folder. What is left out is
 * named by a pattern that needs a name after the slash: `path/` alone is also the entry of a submodule there. Brackets
 * keep a character its own, as Windows' git reads a backslash as a slash.
 */
export const exactly = (path: string) => [
  "--",
  `:(literal)${path}`,
  `:(exclude,glob)${path.replaceAll(/[*?[\\]/g, (ch) => (ch === "\\" ? "[\\\\]" : `[${ch}]`))}/**`,
];

export interface ReaderDeps {
  gitCommand?: string;
  gitRun?: typeof runGit;
}

export function createChangesGit({ gitCommand = "git", gitRun = runGit }: ReaderDeps) {
  const run = async (dir: string, args: string[], signal?: AbortSignal, options: GitOptions = {}): Promise<Run> => {
    // Node starts a process even for a signal that has aborted, and ends it a moment later.
    signal?.throwIfAborted();
    return gitRun(gitCommand, dir, [...NO_MONITOR, ...args], { ...options, env: READ_ONLY, signal });
  };
  /** What git printed; throws when it failed. */
  const must = async (dir: string, args: string[], signal?: AbortSignal, options?: GitOptions): Promise<string> => {
    const r = await run(dir, args, signal, options);
    if (r.code !== 0) throw failed(`git ${args[0] ?? ""}`, r);
    return r.stdout;
  };

  /** The commit a story's folder is compared with: where it left its feature's branch. */
  async function leftAt(dir: string, from: string, signal?: AbortSignal): Promise<string> {
    // While the feature's branch is being merged into the story, the folder already has what others changed: where the
    // merge will leave from is told by both of its sides.
    const gitDir = await gitDirOf(dir);
    const merging = gitDir !== null && (await isThere(join(gitDir, "MERGE_HEAD")));
    const sides = merging ? ["HEAD", "MERGE_HEAD"] : ["HEAD"];
    const r = await run(dir, ["merge-base", `refs/heads/${from}`, ...sides], signal);
    if (r.code === 1) throw new Unreadable(FOLDER_CHANGES_MESSAGES.apart(from));
    if (r.code !== 0) throw failed("git merge-base", r);
    return r.stdout.trim();
  }

  /** The project folder's last commit; the empty tree before its first. */
  async function lastCommit(dir: string, signal?: AbortSignal): Promise<string> {
    const r = await run(dir, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], signal);
    if (r.code === 0) return r.stdout.trim();
    if (!(await createGit(gitCommand).isRepo(dir))) throw new Unreadable(FOLDER_CHANGES_MESSAGES.noRepo);
    // Only names the tree: without `-w` nothing is written.
    return (await must(dir, ["hash-object", "-t", "tree", "--stdin"], signal, { input: "" })).trim();
  }

  /** What `isWorkOf` last answered, by folder and branch, and a hash of all that it was asked about. */
  const told = new Map<string, { asked: string; is: boolean }>();

  /** Whether `commit` is `tip` or before it. */
  async function isIn(dir: string, commit: string, tip: string, signal?: AbortSignal): Promise<boolean> {
    const r = await run(dir, ["merge-base", "--is-ancestor", commit, tip], signal);
    if (r.code > 1) throw failed("git merge-base", r);
    return r.code === 0;
  }

  /**
   * Whether a folder at the bare commit `head` holds the work of the branch `own`, whose tip is `tip`, and not of
   * another one: it is there, before it with work that `from` doesn't have, or after it in no other branch. What
   * another story or the base added after that point is after it too, so their branches have it.
   * Searching thousands of branches takes seconds, so the last answer is kept until a commit or a branch differs.
   */
  async function isWorkOf(
    dir: string,
    head: string,
    own: string,
    tip: string,
    from: string,
    signal?: AbortSignal,
  ): Promise<boolean> {
    if (head === tip) return true;
    const where = ["refs/heads", "refs/remotes"];
    const refs = await must(dir, ["for-each-ref", "--format=%(objectname) %(refname)", ...where], signal);
    const asked = createHash("sha256").update([head, tip, from, refs].join("\0")).digest("hex");
    const key = `${dir}\0${own}`;
    const last = told.get(key);
    if (last?.asked === asked) return last.is;
    const is = await lookUp();
    told.set(key, { asked, is });
    return is;

    async function lookUp() {
      if (await isIn(dir, head, tip, signal)) return !(await isIn(dir, head, `refs/heads/${from}`, signal));
      if (!(await isIn(dir, tip, head, signal))) return false;
      const having = await must(dir, ["for-each-ref", `--contains=${head}`, "--format=%(refname)", ...where], signal);
      // The branch as GitHub has it is the same branch.
      return having
        .split("\n")
        .every((ref) => ["", `refs/heads/${own}`].includes(ref) || ref.replace(/^refs\/remotes\/[^/]+\//, "") === own);
    }
  }

  /** Where the folder `dir` is now: its commit, and its branch unless that is a bare one. */
  async function placeOf(dir: string, signal?: AbortSignal): Promise<{ head: string; branch: string | null }> {
    const out = await must(dir, ["rev-parse", "HEAD", "--symbolic-full-name", "HEAD"], signal);
    const [head = "", ref = ""] = out.trim().split(/\r?\n/);
    return { head, branch: ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : null };
  }
  return {
    must,
    isWorkOf,
    placeOf,
    baseOf: ({ dir, from }: Folder, signal?: AbortSignal) =>
      from === null ? lastCommit(dir, signal) : leftAt(dir, from, signal),

    /** The files git tracks that differ from `base`, committed since or not; only `only`, when it is given. */
    async tracked(dir: string, base: string, inside: Inside, signal?: AbortSignal, only: string[] = []) {
      const diff = (flags: string[], paths: string[]) => ["diff-index", ...flags, "--relative", base, ...paths];
      const r = await run(dir, diff(LIST, only), signal);
      if (r.code === 0) return parseRawNumstat(r.stdout);
      // Git ends at the first file it can't read. Those are found and left out by name, so the rest is listed.
      const named = parseRaw(await must(dir, diff(NAMES, only), signal));
      const held = await heldAmong(dir, [...named.keys()], inside, signal);
      const without = held.map((path) => `:(exclude,literal)${path}`);
      if (held.length === 0 || without.join(" ").length > MOST_NAMED) throw failed("git diff-index", r);
      const paths = [...(only.length > 0 ? only : ["--"]), ...without];
      const rest = parseRawNumstat(await must(dir, diff(LIST, paths), signal));
      const marked = held.map((path): DiffEntry => {
        const status = named.get(path) ?? "modified";
        return { path, status, added: null, removed: null, unread: true };
      });
      return [...rest, ...marked];
    },

    /** The files git doesn't track and isn't told to ignore, and the folders in this one that are repositories. */
    async untracked(dir: string, signal?: AbortSignal, only: string[] = []) {
      const out = await must(dir, ["ls-files", "--others", "--exclude-standard", "-z", ...only], signal);
      const files = new Set<string>();
      const repos: string[] = [];
      for (const path of out.split("\0")) {
        if (path.endsWith("/")) repos.push(path.slice(0, -1));
        else if (path !== "" && !isTempFile(path)) files.add(path);
      }
      return { files, repos };
    },
  };
}
