/**
 * The git an abandoned story needs (STORY-58), over the merge's (merge-git.ts): what would be lost (commits no remote
 * and no feature branch has), which remotes have the story's branch, and taking the branch away. Every deletion is at
 * the commit the warning was made from (a lease), so work that lands meanwhile is never deleted. Nothing here rebases
 * or runs `git commit`.
 */
import { OPENING_LIMITS, runRemote, type RemoteLimits } from "./git-remote.ts";
import { REMOVE_NOTES, type MergeGit } from "./merge-git.ts";
import { moveRefs } from "./own-commits.ts";

export interface AbandonGitDeps {
  gitCommand?: string;
  /** The time limits of what Featra asks a remote by itself (git-remote.ts). */
  limits?: RemoteLimits;
}

/** A remote's copy of the story's branch, at the commit it was read at. */
export interface RemoteCopy {
  remote: string;
  tip: string;
}

/** Which remotes' copies of a branch go with it, and what stays, as the user is told it. */
export interface RemoteCopies {
  /** Copies whose every commit is in the local branch, so deleting them loses nothing the warning didn't name. */
  deletable: RemoteCopy[];
  /** Copies that stay, said. */
  kept: string[];
}

/** The most branches one git command names: Windows takes about 32,000 characters. */
const MOST_NAMED = 100;

export const ABANDON_NOTES = {
  ahead: (branch: string) => `The remote branch ${branch} has commits that aren't here, so it's still there.`,
  made: (path: string) => `The story's folder ${path} has new commits, so it's still there.`,
} as const;

export function createAbandonGit(git: MergeGit, { gitCommand = "git", limits = OPENING_LIMITS }: AbandonGitDeps = {}) {
  /** Runs a git that asks a remote, in time and asking the user nothing: past its time it has failed. */
  const ask = (top: string, args: string[]) =>
    runRemote(gitCommand, top, args, { signal: new AbortController().signal, limits, prompts: false });
  const remotesOf = async (top: string) => (await git.git(top, ["remote"])).stdout.split(/\r?\n/).filter(Boolean);

  /** The commits `git log <args>` lists, newest first, as `<short commit> <subject>`, with the full ones in `shas`. */
  async function log(root: string, args: string[]) {
    const lines = (await git.must(root, ["log", "--format=%H %h %s", ...args, "--"])).stdout
      .split(/\r?\n/)
      .filter(Boolean);
    return {
      shas: lines.map((l) => l.split(" ")[0] ?? ""),
      commits: lines.map((l) => l.slice(l.indexOf(" ") + 1)),
    };
  }

  /**
   * The `--exclude` of each copy of a branch of `remote` here that it doesn't have any more, after a fetch of the rest;
   * of every copy when that can't be asked in time, or when they are more than a command line takes.
   */
  async function outdated(top: string, remote: string): Promise<string[]> {
    const all = [`--exclude=${remote}/*`];
    const fetched = await moveRefs(
      (root, args) => (args[0] === "rev-parse" ? git.git(root, args) : ask(root, args)),
      top,
      ["fetch", "--quiet", "--no-tags", remote],
    );
    if (fetched.code !== 0) return all;
    const heads = await ask(top, ["ls-remote", "--heads", remote]);
    if (heads.code !== 0) return all;
    const there = new Set(heads.stdout.split(/\r?\n/).map((l) => l.split("\trefs/heads/")[1]));
    const refs = await git.must(top, ["for-each-ref", "--format=%(refname:lstrip=2)", `refs/remotes/${remote}/`]);
    const copies = refs.stdout.split(/\r?\n/).filter(Boolean);
    const gone = copies.filter((ref) => !there.has(ref.slice(remote.length + 1)));
    return gone.length > MOST_NAMED ? all : gone.map((ref) => `--exclude=${ref}`);
  }

  /**
   * The commits on the story's branch at `tip` that go with it: those in no `feature` branch, not on `main`, the
   * project's own base branch here, and on no remote-tracking branch but the story's own, which is deleted with it
   * (review fix). `base`, the other branch its PR goes into, may be gone from GitHub since it was fetched: it counts
   * only as each remote has it now, and not when that can't be asked (BUG-104). Undefined, it isn't known, and could be any: then every remote's branch counts only so (BUG-114).
   */
  async function unpushed(
    top: string,
    tip: string,
    branch: string,
    feature: string | null,
    base: string | null | undefined,
    main: string,
  ) {
    const not = [`--exclude=*/${branch}`];
    const kept = feature ? [`refs/heads/${feature}`] : [];
    if (await git.commitOf(top, `refs/heads/${main}`)) kept.push(`refs/heads/${main}`);
    if (base === undefined) for (const remote of await remotesOf(top)) not.push(...(await outdated(top, remote)));
    else if (base !== null)
      for (const remote of await remotesOf(top)) {
        not.push(`--exclude=${remote}/${base}`);
        const there = await git.fetchTip(top, remote, base);
        if (there) kept.push(there);
      }
    return log(top, [tip, "--not", ...not, "--remotes", ...kept]);
  }

  /** The commits made in `folder` since git took it off its branch, which no branch or tag has (BUG-98). */
  const offBranch = (folder: string) => log(folder, ["HEAD", "--not", "--branches", "--tags", "--remotes"]);

  /** Why `folder` stays: commits were made there on no branch since those in `seen` were, or that can't be read. */
  async function madeSince(folder: string, seen: readonly string[]): Promise<string | null> {
    const now = await offBranch(folder).catch(() => null);
    if (now === null) return REMOVE_NOTES.folder(folder);
    return now.shas.every((sha) => seen.includes(sha)) ? null : ABANDON_NOTES.made(folder);
  }

  /**
   * The remotes that have `branch`: a copy whose commits are all in `tip` goes with the branch; one with commits that
   * aren't here, or that can't be reached but was fetched before, stays and is said.
   */
  async function remoteCopies(top: string, branch: string, tip: string | null): Promise<RemoteCopies> {
    const deletable: RemoteCopy[] = [];
    const kept = new Set<string>();
    for (const remote of await remotesOf(top)) {
      const there = await git.remoteTip(top, remote, branch);
      if (there === undefined) {
        if (await git.commitOf(top, `refs/remotes/${remote}/${branch}`)) kept.add(REMOVE_NOTES.remote(branch));
        continue;
      }
      if (there === null) continue;
      if (tip !== null && (there === tip || (await git.isAncestor(top, there, tip)))) {
        deletable.push({ remote, tip: there });
      } else {
        kept.add(ABANDON_NOTES.ahead(branch));
      }
    }
    return { deletable, kept: [...kept] };
  }

  /**
   * Deletes the local `branch` while it is still at `tip`; a note when it stays. Its settings go with it, as `git
   * branch -D` has it, and so does each copy git here has of it on a remote that has nothing `tip` hasn't, which
   * `git branch -D` leaves alone. A branch made later with its name, by a new start of the story, was never on GitHub
   * (BUG-117).
   */
  async function deleteBranch(top: string, branch: string, tip: string): Promise<string | null> {
    const r = await git.move(top, ["update-ref", "-d", `refs/heads/${branch}`, tip]);
    if (r.code !== 0) return REMOVE_NOTES.branch(branch);
    await git.git(top, ["config", "--remove-section", `branch.${branch}`]);
    for (const remote of await remotesOf(top)) {
      const ref = `refs/remotes/${remote}/${branch}`;
      const there = await git.commitOf(top, ref);
      if (there !== null && (await git.isAncestor(top, there, tip)))
        await git.move(top, ["update-ref", "-d", ref, there]);
    }
    return null;
  }

  /**
   * Deletes `branch` on each remote of `copies` through the merge's `deleteRemote`, only while it is still at the commit
   * the warning read there; a note for each that stays.
   */
  async function deleteCopies(top: string, branch: string, copies: readonly RemoteCopy[]): Promise<string[]> {
    const remains = new Set<string>();
    for (const { remote, tip } of copies) {
      const same = async (now: string) => (now === tip ? null : ABANDON_NOTES.ahead(branch));
      const note = await git.deleteRemote(top, remote, branch, same);
      if (note !== null) remains.add(note);
    }
    return [...remains];
  }

  return { unpushed, offBranch, madeSince, remoteCopies, deleteBranch, deleteCopies };
}

export type AbandonGit = ReturnType<typeof createAbandonGit>;
