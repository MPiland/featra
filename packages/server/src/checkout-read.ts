/**
 * A checkout as it is before Featra writes and commits files in it (BUG-99, checkout-commit.ts): where it is, what its
 * index holds for those files, which hooks and signing a commit there takes, and why one there is refused.
 */
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ApiError } from "./api-error.ts";
import { inBatches, type Must } from "./card-commit.ts";
import { entriesOf, treeEntries, type Entries } from "./checkout-index.ts";
import { HOOK_COUNT, HOOK_PATHS, hooksAt, type Hooks } from "./git-hooks.ts";
import { failed, type GitOptions } from "./git-run.ts";

export const CHECKOUT_MESSAGES = {
  mid: (what: string) => `Its folder is in the middle of a ${what}. Finish or abort it, then try again.`,
  notOn: (branch: string) => `Its folder isn't on ${branch} any more. Try again.`,
  moved: (branch: string) => `${branch} moved meanwhile. Try again.`,
  deleted: (path: string) => `${path} was deleted meanwhile. Try again.`,
  staged: (path: string) => `${path} is staged as another version. Commit or unstage it, then try again.`,
  left: (root: string) => `${root} is no longer one of the project's folders.`,
  noMessage: "A hook left the commit without a message.",
} as const;

/** What git leaves in a checkout's git folder while an operation goes on, and what it is called. */
export const OPERATIONS = [
  ["MERGE_HEAD", "merge"],
  ["rebase-merge", "rebase"],
  // `git am` leaves this too.
  ["rebase-apply", "rebase or patch"],
  ["CHERRY_PICK_HEAD", "cherry-pick"],
  ["REVERT_HEAD", "revert"],
  ["BISECT_LOG", "bisect"],
] as const;
/** Those `git commit -- <path>` doesn't refuse, while the checkout is still on its branch. */
const COMMITS_IN = new Set(["revert", "bisect"]);

/** What goes on in a checkout that refuses a commit of a path, or undefined. */
export function inTheMiddle(gitDir: string, onBranch: boolean): string | undefined {
  const going = OPERATIONS.find(([name]) => existsSync(join(gitDir, name)))?.[1];
  return going && onBranch && COMMITS_IN.has(going) ? undefined : going;
}

export interface OwnFile {
  path: string;
  /** What Featra commits. */
  text: string | Buffer;
  /** What the disk has before Featra writes it. */
  was: string | Buffer;
}

/** A checkout as it was before Featra wrote its files: what the commit goes on, and what the index held for them. */
export interface Checkout {
  root: string;
  branch: string;
  /** The commit the branch was at: the new one's parent, and what the branch must still be at to move. */
  tip: string;
  tipTree: string;
  gitDir: string;
  /** The git folder the repository's worktrees share. */
  common: string;
  hooks: Hooks;
  /** Whether the user's settings sign commits. */
  signs: boolean;
  /** What `tip` has at the files' paths, and what the index had. */
  tree: Entries;
  index: Entries;
  files: readonly OwnFile[];
  /** The blob of each file's `text`, in order. */
  blobs: readonly string[];
}

/** What git printed; throws when it fails. */
export async function out(git: Must, root: string, args: string[], options?: GitOptions): Promise<string> {
  const r = await git(root, args, options);
  if (r.code !== 0) throw failed(`git ${args[0] ?? ""}`, r);
  return r.stdout;
}

/** The blob of `text` at `path`, through the line endings and filters git applies to that path. */
const blobOf = async (git: Must, root: string, path: string, text: string | Buffer) =>
  (await out(git, root, ["hash-object", "-w", `--path=${path}`, "--stdin"], { input: text })).trim();

/** Where the checkout at `root` is: its git folder, its commit and its branch's ref ("HEAD" when on none), and `more`. */
export async function whereIs(git: Must, root: string, more: readonly string[] = []) {
  const args = ["rev-parse", ...more, "--absolute-git-dir", "HEAD^{commit}", "--symbolic-full-name", "HEAD"];
  const lines = (await out(git, root, args)).trimEnd().split(/\r?\n/);
  const [gitDir = "", tip = "", ref = ""] = lines.slice(-3);
  return { gitDir, tip, ref, printed: lines.slice(0, -3) };
}

/** The git folder shared by the worktrees of the repository `gitDir` is one of: a worktree's own names it in a file. */
const commonOf = (gitDir: string) =>
  readFile(join(gitDir, "commondir"), "utf8").then(
    (to) => resolve(gitDir, to.trim()),
    () => gitDir,
  );

/**
 * Whether the checkout `at` read is on its branch still, from git's own HEAD file: a git costs a click most of a tenth
 * of a second on Windows. Where the file doesn't say (a repository with another ref format, a commit), git does.
 */
export async function onBranchStill(git: Must, { root, gitDir, branch }: Checkout): Promise<boolean> {
  const head = await readFile(join(gitDir, "HEAD"), "utf8").catch(() => "");
  const named = /^ref: (refs\/heads\/.*)$/m.exec(head)?.[1];
  const ref = named && named !== "refs/heads/.invalid" ? named : (await whereIs(git, root)).ref;
  return ref === `refs/heads/${branch}`;
}

/** Whether the user's settings sign commits, and whether they have hooks: `commit-tree` reads neither. */
async function settingsOf(git: Must, root: string) {
  const r = await git(root, ["config", "-z", "--get-regexp", "^(hook\\..*|commit\\.gpgsign)$"]);
  // 1 is no such setting. One that can't be read may ask for signing or a hook, which mustn't be skipped unsaid.
  if (r.code !== 0 && r.code !== 1) throw failed("git config", r);
  const all = r.stdout.split("\0").filter(Boolean);
  const signing = all.findLast((s) => /^commit\.gpgsign(\n|$)/.test(s))?.split("\n");
  // Git's own booleans: a name alone is true, as is any number but 0.
  const signs = signing !== undefined && !/^(false|no|off|0+|)$/i.test(signing[1] ?? "true");
  return { signs, configured: all.some((s) => s.startsWith("hook.")) };
}

/**
 * Reads the checkout at `root` before Featra writes `files` in it, all at once: each git is a new process, which the
 * user waits for (BUG-81), so `commitFiles` makes sure the branch wasn't moving. Refuses one that isn't on `branch`, or in the middle of a merge, rebase or cherry-pick, and a file the user staged as another version than the
 * disk has: the commit would take that version's place in the index, the only place it is.
 */
export async function readCheckout(
  git: Must,
  root: string,
  branch: string,
  files: readonly OwnFile[],
): Promise<Checkout> {
  const paths = files.map((f) => f.path);
  const [where, { signs, configured }, tree, index, blobs] = await Promise.all([
    whereIs(git, root, [...HOOK_PATHS, "HEAD^{tree}"]),
    settingsOf(git, root),
    treeEntries(git, root, "HEAD", paths),
    entriesOf(git, root, paths),
    inBatches(files, (f) => blobOf(git, root, f.path, f.text)),
  ]);
  const { gitDir, tip, ref } = where;
  const onBranch = ref === `refs/heads/${branch}`;
  const going = inTheMiddle(gitDir, onBranch);
  if (going) throw new ApiError(CHECKOUT_MESSAGES.mid(going));
  if (!onBranch) throw new ApiError(CHECKOUT_MESSAGES.notOn(branch));
  for (const { path, was } of files) {
    const [entry, ...more] = index.get(path) ?? [];
    if (!entry || more.length > 0 || entry === tree.get(path)?.[0]) continue;
    if (!entry.includes(await blobOf(git, root, path, was))) throw new ApiError(CHECKOUT_MESSAGES.staged(path));
  }
  const [common, hooks] = await Promise.all([
    commonOf(gitDir),
    hooksAt(root, where.printed.slice(0, HOOK_COUNT), configured),
  ]);
  const tipTree = where.printed.at(-1) ?? "";
  return { root, branch, tip, tipTree, gitDir, common, hooks, signs, tree, index, files, blobs };
}
