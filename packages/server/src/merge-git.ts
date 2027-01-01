/**
 * The git a story's merge needs (STORY-12, ADR 0034). The merge commit is made with plumbing (`merge-tree`, then the
 * card written into its tree), so no checkout is touched until it is published: by a fast-forward of the checkout
 * that has the feature branch, which git refuses when local changes are in the way, else by `update-ref` with the old
 * value. A conflict, a dirty target or a branch that moved meanwhile leaves every branch and file as it was. Nothing
 * here forces, rebases or runs `git commit`.
 */
import { CARDS_DIR, idFromFileName, MERGE_MESSAGES } from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { isTempFile } from "./atomic-write.ts";
import { place as placeBranch } from "./branch-place.ts";
import { commitWithCard, type CardWriteGuard, type CommitFile, type Must } from "./card-commit.ts";
import { checkoutOf as checkoutIn } from "./git-checkout.ts";
import { failed, runGit, type GitOptions } from "./git-run.ts";
import { moveRefs } from "./own-commits.ts";
import { nestedWork } from "./nested-work.ts";
import { FOLDER_NOTES, removeWorktree, type RemovalOptions } from "./worktree-remove.ts";

/** A merge's tree, or the files that conflict. */
export type MergeTree = { tree: string } | { conflicts: string[] };

/** What a merge commit is: its parents, and the card written into it. */
export interface MergeCommitInput {
  /** The branch it lands on, first; the commit merged into it, second. One parent makes a plain card commit on it. */
  parents: readonly string[];
  /** Whether the second parent adds only its history: the first has its work already, or had it and took it out. */
  historyOnly?: boolean;
  path: string;
  /** The card's text; null deletes it (STORY-58). */
  text: string | null;
  message: string;
  /** Other files of the card to delete: its old names, when it was renamed. */
  drop?: readonly string[];
  /** Other files written in the same commit (STORY-97's hand-in). */
  files?: readonly CommitFile[];
}

export interface RemovedStory {
  /** What couldn't be removed, as the user is told it. */
  remains: string[];
  /** Whether git let the worktree go: while it hasn't, the branches stay. Its folder may still be there, said. */
  removed: boolean;
}

export const REMOVE_NOTES = {
  ...FOLDER_NOTES,
  branch: (branch: string) => `The branch ${branch} is still there.`,
  remote: (branch: string) => `The remote branch ${branch} is still there.`,
  /** Nobody looked whether it is still there (BUG-153). */
  unasked: (branch: string) => `Featra closed before it could delete the remote branch ${branch}.`,
  unmerged: (branch: string) => `The remote branch ${branch} has commits that aren't merged, so it's still there.`,
  kept: (path: string) => `The story's folder ${path} has changes not committed yet, so it's still there.`,
} as const;

/** What a git before 2.38, whose `merge-tree` has no `--write-tree`, says to it. */
const OLD_MERGE_TREE = /usage: git merge-tree/i;

/** A file with a change not committed; `missing` when the last commit has it and the folder doesn't. */
interface Change {
  path: string;
  missing: boolean;
}

/**
 * `git status -z` entries: a rename or copy carries its old path as the next entry, which is skipped. Featra's own
 * temporary files aren't anyone's work (BUG-134).
 */
function statusChanges(out: string): Change[] {
  const entries = out.split("\0").filter(Boolean);
  const changes: Change[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i] ?? "";
    // The second letter tells the folder from the index, the first the index from the commit: one only added or renamed
    // there isn't in the commit, and `DD` and `UD` are a merge's.
    const path = entry.slice(3);
    if (!isTempFile(path)) changes.push({ path, missing: /^[ MT]D/.test(entry) });
    if (entry[0] !== "R" && entry[0] !== "C") continue;
    const from = entries[++i];
    // A file of the user's that is gone, and that git takes for renamed to the temporary one.
    if (from && entry[0] === "R" && isTempFile(path) && !isTempFile(from)) changes.push({ path: from, missing: false });
  }
  return changes;
}

/** `run` is the platform's git: runGit, unless a test stands in for an old or busy one. */
export function createMergeGit(gitCommand = "git", run = runGit) {
  const git = (root: string, args: string[], options?: GitOptions) => run(gitCommand, root, args, options);
  const must: Must = async (root, args, options) => {
    const r = await git(root, args, options);
    if (r.code !== 0) throw failed(`git ${args[0] ?? ""}`, r);
    return r;
  };
  /** Runs a git that moves a ref or worktree: the Work list's watches hear it (BUG-61, ADR 0066). */
  const move = (root: string, args: string[]) => moveRefs(git, root, args);
  /** The commit `ref` is at, or null when there is none. */
  async function commitOf(top: string, ref: string): Promise<string | null> {
    const r = await git(top, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
    return r.code === 0 ? r.stdout.trim() : null;
  }

  /** The working tree that has `branch` checked out, or is rebasing it; null when none has. */
  const checkoutOf = (top: string, branch: string) => checkoutIn(git, top, branch);

  /** Whether `a` is in `b`'s history (or is `b`). */
  async function isAncestor(top: string, a: string, b: string): Promise<boolean> {
    return (await git(top, ["merge-base", "--is-ancestor", a, b])).code === 0;
  }

  /**
   * The files with changes that aren't committed in the working tree at `root`, untracked ones too, except `ignore`. Git
   * may not bring the index up to date as it looks: right after this a story's folder is removed, and a file written
   * then would be taken for someone's new work (BUG-101).
   */
  async function changes(root: string, ignore: string): Promise<Change[]> {
    const look = ["status", "--porcelain=v1", "-z", "--untracked-files=all"];
    const out = (await must(root, look, { env: { GIT_OPTIONAL_LOCKS: "0" } })).stdout;
    return statusChanges(out).filter((c) => c.path !== ignore);
  }

  /** The paths of `changes`. */
  const uncommitted = async (root: string, ignore: string): Promise<string[]> =>
    (await changes(root, ignore)).map((c) => c.path);

  /** The tree that merging `theirs` into `ours` makes, or the files that conflict. Touches no checkout. */
  async function mergeTree(top: string, ours: string, theirs: string): Promise<MergeTree> {
    const args = ["merge-tree", "--write-tree", "--name-only", "--no-messages", ours, theirs];
    const r = await git(top, args);
    const [tree = "", ...files] = r.stdout.split(/\r?\n/).filter(Boolean);
    if (r.code === 0) return { tree };
    if (r.code === 1) return { conflicts: [...new Set(files)] };
    if (OLD_MERGE_TREE.test(r.stderr)) throw new ApiError(MERGE_MESSAGES.oldGit);
    throw failed("git merge-tree", r);
  }

  /**
   * The commit `input` describes: with two parents, the merge of the second into the first (or the first's files as
   * they are, `historyOnly`) with the card replaced, or the files that conflict; with one, that commit with the card replaced. Not on any branch yet.
   */
  async function mergeCommit(
    top: string,
    input: MergeCommitInput,
  ): Promise<{ commit: string } | { conflicts: string[] }> {
    const [ours, theirs] = input.parents;
    if (!ours) throw new Error("A merge commit needs a parent.");
    const merged = theirs && !input.historyOnly ? await mergeTree(top, ours, theirs) : { tree: ours };
    if ("conflicts" in merged) return merged;
    return { commit: await commitWithCard(must, top, { ...input, tree: merged.tree }) };
  }

  /** `place`, with the git it runs (BUG-77): when `bare`, a checkout that has the branch is "checkedOut". */
  const place = (
    top: string,
    branch: string,
    commit: string,
    old: string,
    bare: boolean,
    still?: () => Promise<boolean>,
  ) => placeBranch({ git, move, commitOf, checkoutOf }, top, branch, commit, old, bare, still);

  /**
   * Moves `branch` from `old` to `commit`, which has `old` in its history. Where a checkout has the branch it fast-
   * forwards there, so its files follow; false, with nothing changed, when git refuses (local changes in the way), the
   * branch moved meanwhile, or a checkout of it appeared as it moved. Once moved, the Work list's watches are told
   * before it returns (BUG-61, ADR 0066). `still` as in `place` (branch-place.ts).
   */
  const publish = async (
    top: string,
    branch: string,
    commit: string,
    old: string,
    still?: () => Promise<boolean>,
  ): Promise<boolean> => (await place(top, branch, commit, old, false, still)) === "made";

  /**
   * Writes the card at `input.path` (its text, or null to delete it) on `branch` with a commit made by plumbing, so no
   * checkout is touched unless it has the branch, which then fast-forwards (STORY-58's feature-branch write, shared with
   * STORY-13's bug filing). "same" when the branch has the card so already, and nothing is committed; "missing" when
   * there is no such branch; "busy", with nothing changed, when the branch can't take it (local changes in the way, or
   * it moved meanwhile); "moved" when it isn't at `guard.parent`, the commit the caller read it at; "taken" when
   * `guard.create` names a card ID the branch already has; "checkedOut", with nothing changed, when `guard.bare` and a
   * checkout has the branch.
   */
  async function commitCardOn(
    top: string,
    branch: string,
    input: Omit<MergeCommitInput, "parents">,
    guard: CardWriteGuard,
  ): Promise<"made" | "same" | "missing" | "busy" | "moved" | "taken" | "checkedOut"> {
    const old = await commitOf(top, `refs/heads/${branch}`);
    if (!old) return "missing";
    if (old !== guard.parent) return "moved";
    if (guard.bare && (await checkoutOf(top, branch)) !== null) return "checkedOut";
    if (guard.create !== undefined) {
      const listed = await git(top, ["ls-tree", "--name-only", old, `${CARDS_DIR}/`]);
      const names = listed.stdout.split(/\r?\n/).filter(Boolean);
      if (names.some((n) => n === input.path || idFromFileName(n.slice(CARDS_DIR.length + 1)) === guard.create)) {
        return "taken";
      }
    }
    const made = await mergeCommit(top, { ...input, parents: [old] });
    if ("conflicts" in made) return "busy";
    const trees = (await git(top, ["rev-parse", `${made.commit}^{tree}`, `${old}^{tree}`])).stdout.split(/\r?\n/);
    if (trees[0] === trees[1]) return "same";
    return place(top, branch, made.commit, old, guard.bare === true);
  }

  /** Removes the worktree at `folder`, waiting briefly while Windows still holds something in it (BUG-90). */
  const removeFolder = (top: string, folder: string, options?: RemovalOptions) =>
    removeWorktree(git, top, folder, options);

  /**
   * Removes a merged story's worktree and its local branch, which must be in `into`'s history. What can't go stays,
   * and is said. A worktree with uncommitted changes besides its card (`card`) stays whole, branch too, so `--force`
   * only ever discards the card, which the feature branch has. So does one with unsaved work in a repository or
   * worktree inside it (BUG-93) or in its own unfinished rebase or merge (BUG-98): only the other files git ignores
   * are left to lose. The branch doesn't wait for a folder that is still in use once git let the worktree go (BUG-90).
   */
  async function removeStory(
    top: string,
    folder: string,
    card: string,
    branch: string,
    into: string,
  ): Promise<RemovedStory> {
    const remains: string[] = [];
    const changed = async () => ((await uncommitted(folder, card)).length > 0 ? REMOVE_NOTES.kept(folder) : null);
    const before = await changed();
    // Asked again after the look inside the folder, which can take seconds.
    const { dropped, note } =
      before === null ? await removeFolder(top, folder, { stays: changed }) : { dropped: false, note: before };
    if (note !== null) remains.push(note);
    if (!dropped) return { remains: [...remains, REMOVE_NOTES.branch(branch)], removed: false };
    const tip = await commitOf(top, `refs/heads/${branch}`);
    const inFeature = tip !== null && (await isAncestor(top, tip, `refs/heads/${into}`));
    if (tip !== null && (!inFeature || (await move(top, ["branch", "-D", branch])).code !== 0)) {
      remains.push(REMOVE_NOTES.branch(branch));
    }
    return { remains, removed: true };
  }

  /** The commit `branch` is at on `remote`: null when it has no such branch, undefined when it can't be reached. */
  async function remoteTip(top: string, remote: string, branch: string): Promise<string | null | undefined> {
    const ref = `refs/heads/${branch}`;
    const r = await git(top, ["ls-remote", "--heads", remote, ref]);
    if (r.code !== 0) return undefined;
    const line = r.stdout.split(/\r?\n/).find((l) => l.endsWith(`\t${ref}`));
    return line ? (line.split("\t")[0] ?? null) : null;
  }

  /**
   * Deletes `branch` on `remote` when `safe` allows its tip there (null; else why it stays), and only at that commit (a
   * lease), so a push that lands meanwhile is never deleted. Null once gone (one already gone counts), else what to tell
   * the user. Merge and Abandon both delete through this, each with its own `safe`.
   */
  async function deleteRemote(
    top: string,
    remote: string,
    branch: string,
    safe: (tip: string) => Promise<string | null>,
  ): Promise<string | null> {
    const tip = await remoteTip(top, remote, branch);
    if (tip === null) return null;
    if (tip === undefined) return REMOVE_NOTES.remote(branch);
    const why = await safe(tip);
    if (why !== null) return why;
    const r = await git(top, ["push", `--force-with-lease=refs/heads/${branch}:${tip}`, remote, "--delete", branch]);
    return r.code === 0 ? null : REMOVE_NOTES.remote(branch);
  }

  /** Merge's `safe`: everything on the remote branch is merged into `into`. */
  const mergedInto =
    (top: string, branch: string, into: string) =>
    async (tip: string): Promise<string | null> =>
      (await isAncestor(top, tip, `refs/heads/${into}`)) ? null : REMOVE_NOTES.unmerged(branch);

  /**
   * Deletes `branch` from every remote that has it, after a merge made without GitHub, as `deleteRemote` does. A
   * remote that can't be reached, but whose copy Featra fetched before, is said; one that doesn't have it is left alone.
   */
  async function deleteFromRemotes(top: string, branch: string, into: string): Promise<string[]> {
    const remains = new Set<string>();
    const remotes = (await git(top, ["remote"])).stdout.split(/\r?\n/).filter(Boolean);
    for (const remote of remotes) {
      const tip = await remoteTip(top, remote, branch);
      if (tip === undefined && (await commitOf(top, `refs/remotes/${remote}/${branch}`))) {
        remains.add(REMOVE_NOTES.remote(branch));
      }
      if (!tip) continue;
      const note = await deleteRemote(top, remote, branch, mergedInto(top, branch, into));
      if (note !== null) remains.add(note);
    }
    return [...remains];
  }

  /** That `branch` is still on a remote, when it is (or was, on one that can't be reached): it stays with the rest. */
  async function stillOnRemotes(top: string, branch: string): Promise<string[]> {
    const remotes = (await git(top, ["remote"])).stdout.split(/\r?\n/).filter(Boolean);
    for (const remote of remotes) {
      const tip = await remoteTip(top, remote, branch);
      const there = tip === undefined ? await commitOf(top, `refs/remotes/${remote}/${branch}`) : tip;
      if (there !== null) return [REMOVE_NOTES.remote(branch)];
    }
    return [];
  }

  /** Fetches `branch` from `remote` (git ≥2.48 can move `origin/HEAD` too): its commit there, or null. */
  async function fetchTip(top: string, remote: string, branch: string): Promise<string | null> {
    const ref = `refs/remotes/${remote}/${branch}`;
    const r = await move(top, ["fetch", "--quiet", "--no-tags", remote, `+refs/heads/${branch}:${ref}`]);
    return r.code === 0 ? commitOf(top, ref) : null;
  }

  return {
    git,
    must,
    move,
    commitOf,
    checkoutOf,
    isAncestor,
    changes,
    uncommitted,
    mergeTree,
    mergeCommit,
    publish,
    commitCardOn,
    removeFolder,
    removeStory,
    /** The unsaved work in repositories and worktrees inside `folder`, which removing it would lose (BUG-93). */
    nestedWork: (folder: string) => nestedWork(git, folder),
    remoteTip,
    deleteRemote,
    mergedInto,
    deleteFromRemotes,
    stillOnRemotes,
    fetchTip,
  };
}

export type MergeGit = ReturnType<typeof createMergeGit>;
