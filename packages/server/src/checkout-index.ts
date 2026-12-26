/**
 * What a checkout's index holds for a few paths, and putting it there (BUG-99): each path's entries as
 * `git ls-files -s` lists them ("mode blob stage<TAB>path"), which `git update-index --index-info` takes back.
 */
import type { Must } from "./card-commit.ts";
import type { Checkout } from "./checkout-read.ts";
import { failed, failedRun, runPatiently } from "./git-run.ts";

/** Each path's entries: one, or one per side of a conflict; no path, no entry. */
export type Entries = Map<string, string[]>;

/** `git` on the checkout's own git folder, so one in a folder whose `.git` is gone never finds a repository around it. */
export const pinned =
  (git: Must, { gitDir }: Checkout): Must =>
  (dir, args, options) =>
    git(dir, args, { ...options, env: { ...options?.env, GIT_DIR: gitDir } });

function listed(text: string): Entries {
  const entries: Entries = new Map();
  for (const entry of text.split("\0").filter(Boolean)) {
    const path = entry.slice(entry.indexOf("\t") + 1);
    entries.set(path, [...(entries.get(path) ?? []), entry]);
  }
  return entries;
}

/** The entries of `paths` in the checkout's index, or in the one `env` names. */
export async function entriesOf(git: Must, root: string, paths: readonly string[], env?: Record<string, string>) {
  const args = ["--literal-pathspecs", "ls-files", "-s", "-z", "--", ...paths];
  const r = await git(root, args, env && { env });
  if (r.code !== 0) throw failed("git ls-files", r);
  return listed(r.stdout);
}

/** What commit `rev` has at `paths`, as the entries an index would have for them. */
export async function treeEntries(git: Must, root: string, rev: string, paths: readonly string[]): Promise<Entries> {
  const r = await git(root, ["--literal-pathspecs", "ls-tree", "-z", "--full-tree", rev, "--", ...paths]);
  if (r.code !== 0) throw failed("git ls-tree", r);
  return listed(r.stdout.replace(/(\d+) \w+ ([0-9a-f]+)\t/g, "$1 $2 0\t"));
}

/** Puts `entries` in the checkout's index, or in the one `env` names, waiting while another git keeps it locked. */
export async function putEntries(
  git: Must,
  root: string,
  entries: readonly string[],
  env?: Record<string, string>,
): Promise<void> {
  const args = ["update-index", "--add", "-z", "--index-info"];
  const input = entries.map((e) => `${e}\0`).join("");
  const r = await runPatiently((dir, a) => git(dir, a, { input, ...(env ? { env } : {}) }), root, args);
  if (r.code !== 0) throw failedRun(args, r);
}

/**
 * Takes Featra's `entries` out of the checkout's index again, each path to what it held before Featra: what `at` read,
 * or, where that was only its commit's own, what the commit the checkout is on by now has. A path something else staged
 * since is left.
 */
export async function restoreEntries(git: Must, at: Checkout, entries: Entries): Promise<void> {
  const paths = [...entries.keys()];
  const [now, head] = await Promise.all([entriesOf(git, at.root, paths), treeEntries(git, at.root, "HEAD", paths)]);
  const ours = (path: string) => {
    const entry = entries.get(path)?.[0];
    return now.get(path)?.[0] === (entry?.startsWith("0 ") ? undefined : entry);
  };
  const held = (path: string) => {
    const before = at.index.get(path) ?? [];
    return (before[0] === at.tree.get(path)?.[0] ? head.get(path) : before) ?? [];
  };
  const mine = paths.filter(ours);
  // Each path is taken out first, so one that held nothing, or both sides of a conflict, is as it was.
  const back = mine.map((path) => `0 ${"0".repeat(at.tip.length)}\t${path}`).concat(mine.flatMap(held));
  if (back.length > 0) await putEntries(git, at.root, back);
}
