/**
 * Featra's card-only bookkeeping commit (STORY-52, ADR 0024), shared by starting a feature and by a story added to a
 * started feature (STORY-9), and the merge commit that brings a story into its feature (STORY-12, ADR 0034): built
 * with git plumbing so no checkout, index, hook or file of the user's is touched. The card becomes a blob (with, for a hand-in, the knowledge files it
 * lists: STORY-97), a temporary index seeded from a tree takes those paths, `write-tree` and `commit-tree` make the commit, and the caller
 * publishes it with `update-ref` (or a fast-forward of the checkout that has the branch).
 */
import { rm } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { join } from "node:path";
import type { GitOptions, Run } from "./git-run.ts";

/** How long a file Windows still holds is retried before giving up: briefly, as `rm` does here. */
export const BUSY_RETRY = { maxRetries: 20, retryDelay: 100 } as const;

/** What git says when another git holds a lock it needs, or Windows a file it renames a lock over. */
const LOCKED = /\.lock'?: File exists|unable to create .*\.lock|unable to (?:rename|write|append)|permission denied/i;
/** What git says when a ref isn't at the commit it was to move from. */
const MOVED = /but expected|reference already exists/i;

/**
 * A git that writes a ref or the index, tried again briefly while another git holds a lock it needs (PR #140
 * re-review): the ref's or index's lock, or on Windows the ref file a reader still has open as git renames its lock
 * over it. Run once, then retried up to `BUSY_RETRY.maxRetries` times (so 21 runs at most), as `rm` counts its
 * retries. A refusal for any other reason, the ref having moved among them, is final.
 */
export async function whileLocked(run: () => Promise<Run>): Promise<Run> {
  for (let retries = 0; ; retries++) {
    const r = await run();
    if (r.code === 0 || retries >= BUSY_RETRY.maxRetries || !LOCKED.test(r.stderr) || MOVED.test(r.stderr)) return r;
    await sleep(BUSY_RETRY.retryDelay);
  }
}

/** Runs git in `root` and throws when it fails. */
export type Must = (root: string, args: string[], options?: GitOptions) => Promise<Run>;

export interface CardCommit {
  /** The new commit, not yet on any branch. */
  commit: string;
  /** The commit it is made on: what a branch must still be at for the commit to replace it. */
  parent: string;
}

/** The commit: `parentRef`'s tree with the one card `path` replaced by `text`, in a temporary index that is gone afterwards. */
export async function commitCard(
  must: Must,
  top: string,
  parentRef: string,
  path: string,
  text: string,
  message: string,
): Promise<CardCommit> {
  // The parent is read while the commit's other reads and blobs are made, not before them (BUG-81).
  const [parent, prepared] = await Promise.all([
    must(top, ["rev-parse", "--verify", `${parentRef}^{commit}`]).then((r) => r.stdout.trim()),
    prepare(must, top, [{ path, text }]),
  ]);
  const commit = await build(must, top, prepared, { tree: parent, parents: [parent], path, text, message });
  return { commit, parent };
}

export interface CardTree {
  /** The tree (or a commit, whose tree it is) the card goes into. */
  tree: string;
  /** The new commit's parents: one, or two for a merge commit. */
  parents: readonly string[];
  path: string;
  /** The card's text; null deletes it (STORY-58: an abandoned story's card discarded). */
  text: string | null;
  message: string;
  /** Other files of the card to delete: its old names, when it was renamed. */
  drop?: readonly string[];
  /** Other files written in the same commit, so they land with the card or not at all (STORY-97's hand-in). */
  files?: readonly CommitFile[];
}

/** A file a card commit writes besides the card. */
export interface CommitFile {
  path: string;
  text: string;
}

/**
 * A commit of `tree` with the card `path` replaced by `text` (or deleted), and any other `files` written, on
 * `parents`. Not on any branch.
 */
export async function commitWithCard(must: Must, top: string, card: CardTree) {
  const written = [...(card.files ?? []), ...(card.text === null ? [] : [{ path: card.path, text: card.text }])];
  return build(must, top, await prepare(must, top, written), card);
}

/** What a commit needs before its index: the git folder its temporary index goes in, and each file written as a blob. */
interface Prepared {
  gitDir: string;
  blobs: { path: string; blob: string }[];
}

/** How many files' blobs are written at once, so a hand-in of many files doesn't start a git for each at the same time. */
const HASH_AT_ONCE = 8;

/**
 * Reads the git folder while writing the files' blobs, `HASH_AT_ONCE` at a time: each git is a new process, which a
 * busy Windows machine can take most of a second to start, so independent ones don't wait for each other (BUG-81).
 */
async function prepare(must: Must, top: string, files: readonly CommitFile[]): Promise<Prepared> {
  const hash = async (file: CommitFile) => ({
    path: file.path,
    blob: (await must(top, ["hash-object", "-w", "--no-filters", "--stdin"], { input: file.text })).stdout.trim(),
  });
  const hashAll = async () => {
    const blobs: Prepared["blobs"] = [];
    for (let i = 0; i < files.length; i += HASH_AT_ONCE)
      blobs.push(...(await Promise.all(files.slice(i, i + HASH_AT_ONCE).map(hash))));
    return blobs;
  };
  const [dir, blobs] = await Promise.all([must(top, ["rev-parse", "--absolute-git-dir"]), hashAll()]);
  return { gitDir: dir.stdout.trim(), blobs };
}

/** The commit from `prepared`: the tree in a temporary index, the card and files put in it, and the commit made. */
async function build(
  must: Must,
  top: string,
  { gitDir, blobs }: Prepared,
  { tree, parents, path, text, message, drop = [] }: CardTree,
) {
  const index = join(gitDir, `featra-card-${process.pid}-${Date.now()}.index`);
  const env = { GIT_INDEX_FILE: index };
  try {
    await must(top, ["read-tree", tree], { env });
    const gone = [...drop, ...(text === null ? [path] : [])].filter((p, i, all) => all.indexOf(p) === i);
    if (gone.length > 0) await must(top, ["update-index", "--force-remove", "--", ...gone], { env });
    // On standard input, one NUL-ended entry per file, so no number of files reaches Windows' command-line limit. A
    // path given twice takes its last entry.
    const entries = blobs.map(({ path: file, blob }) => `100644 ${blob}\t${file}\0`).join("");
    if (entries) await must(top, ["update-index", "--add", "-z", "--index-info"], { env, input: entries });
    const written = (await must(top, ["write-tree"], { env })).stdout.trim();
    const args = ["commit-tree", written, ...parents.flatMap((p) => ["-p", p]), "-m", message];
    return (await must(top, args)).stdout.trim();
  } finally {
    removeLater(index);
  }
}

/** The temporary indexes being removed now. */
const removals = new Set<Promise<void>>();

/**
 * Removes a temporary index without making the commit wait for it (BUG-67). Windows can hold a file git has just written
 * (an antivirus scan, say), and `rm` then retries for up to about 21 s: the commit is made by then, and its caller
 * (Start's branch, a story's card) is what the user waits for. An index Windows never lets go is left in the git folder,
 * where git ignores it; that never fails the commit.
 */
function removeLater(index: string): void {
  const removal: Promise<void> = rm(index, { force: true, ...BUSY_RETRY })
    .catch(() => undefined)
    .finally(() => removals.delete(removal));
  removals.add(removal);
}

/** Settles once every temporary index being removed now is gone, or given up on. */
export async function cardIndexesRemoved(): Promise<void> {
  await Promise.all(removals);
}

/** What a card write by plumbing expects of its branch (STORY-13 review). */
export interface CardWriteGuard {
  /** The commit the caller's scan read the branch at; the write is "busy" when the branch is anywhere else. */
  parent: string | null;
  /** A new card's ID: the write is "taken" when the branch already has a card file with that ID. */
  create?: string;
  /** Only where no checkout has the branch, so no working copy's files change: "checkedOut" otherwise (STORY-97). */
  bare?: boolean;
}
