/**
 * Commits files of Featra's in a checkout that has the branch, as Featra wrote them and never as the disk has them by
 * then (BUG-99, ADR 0075). `git commit -- <card>` reads the file again: one another program changed is committed as
 * Featra's, and one that is gone, as when its worktree is being removed, is committed as deleted. So the commit is built
 * in a temporary index from Featra's own text, and the branch moves only from the commit read before the write.
 *
 * What `git commit` does for the user is kept: their hooks (git-hooks.ts), signing, identity, line endings and filters,
 * their other staged and unstaged changes, and a merge, rebase or cherry-pick in progress, which refuses the commit.
 */
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ApiError } from "./api-error.ts";
import { removeLater, type Must } from "./card-commit.ts";
import { leftUncommitted, onDisk } from "./checkout-files.ts";
import { entriesOf, pinnedTo, putEntries, restoreEntries, treeEntries, type Entries } from "./checkout-index.ts";
import {
  CHECKOUT_MESSAGES,
  inTheMiddle,
  onBranchStill,
  out,
  whereIs,
  type Checkout,
  type OwnFile,
} from "./checkout-read.ts";
import { mayRun, runHook } from "./git-hooks.ts";
import { failedRun, LOCK_WAITS } from "./git-run.ts";
import { moveRefs } from "./own-commits.ts";
import { sameCard } from "./same-card.ts";

export interface Committed {
  commit: string;
  /** Whether the checkout is still on the branch; when it isn't, its index was put back. */
  stayed: boolean;
}

/** The commit's message once the hooks that may change it ran, cleaned as `git commit -m` cleans it. */
async function messageOf(git: Must, { root, gitDir, hooks }: Checkout, message: string, env: Record<string, string>) {
  const file = join(gitDir, "COMMIT_EDITMSG");
  await writeFile(file, `${message}\n`);
  await runHook(git, root, hooks, "prepare-commit-msg", { args: [file, "message"], env });
  await runHook(git, root, hooks, "commit-msg", { args: [file], env });
  const said = await readFile(file, "utf8");
  if (said === `${message}\n`) return said;
  const clean = await out(git, root, ["stripspace"], { input: said });
  if (!clean.trim()) throw new ApiError(CHECKOUT_MESSAGES.noMessage);
  return clean;
}

/**
 * Settles what the hooks staged of Featra's own files in the temporary index `env` names: a text that is the same card
 * is a formatter's, and is committed; any other isn't Featra's, so Featra's goes back. The entries to commit, and the
 * paths whose other text is left on disk.
 */
async function settle(git: Must, root: string, own: Entries, files: readonly OwnFile[], env: Record<string, string>) {
  const staged = await entriesOf(git, root, [...own.keys()], env);
  const final: Entries = new Map(own);
  const left: string[] = [];
  for (const { path, text } of files) {
    const entry = staged.get(path)?.[0];
    if (entry === own.get(path)?.[0]) continue;
    const theirs = entry ? await out(git, root, ["cat-file", "blob", entry.split(" ")[1] ?? ""]) : null;
    if (entry && theirs !== null && sameCard(theirs, text.toString())) final.set(path, [entry]);
    else left.push(path);
  }
  const back = left.flatMap((p) => own.get(p) ?? []);
  if (back.length > 0) await putEntries(git, root, back, env);
  return { final, left };
}

/**
 * What the checkout's index takes for the commit of tree `built`: Featra's entries, and each other file a hook staged
 * whose own entry the user hadn't changed.
 */
async function withHooked(git: Must, { root, tip }: Checkout, built: string, final: Entries): Promise<Entries> {
  const raw = (await out(git, root, ["diff-tree", "-r", "-z", "--no-renames", tip, built])).split("\0");
  const others: { path: string; was: string | undefined; entry: string }[] = [];
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const [oldMode = "", mode = "", old = "", blob = ""] = (raw[i] ?? "").slice(1).split(" ");
    const path = raw[i + 1] ?? "";
    const gone = mode === "000000";
    const was = oldMode === "000000" ? undefined : `${oldMode} ${old} 0\t${path}`;
    if (!final.has(path)) others.push({ path, was, entry: `${gone ? "0" : mode} ${blob}${gone ? "" : " 0"}\t${path}` });
  }
  if (others.length === 0) return final;
  const paths = others.map((o) => o.path);
  const now = await entriesOf(git, root, paths);
  const free = others.filter((o) => now.get(o.path)?.[0] === o.was);
  return new Map([...final, ...free.map((o): [string, string[]] => [o.path, [o.entry]])]);
}

/**
 * Moves the branch from the checkout's commit to `commit`, with `entries` in the checkout's index first, so an index
 * another git keeps locked refuses the write before anything moved. Neither stays in a checkout that left the branch.
 */
async function publish(git: Must, at: Checkout, commit: string, message: string, entries: Entries): Promise<boolean> {
  const { root, branch, tip } = at;
  const pinned: Must = (dir, args, options) => git(dir, args, { ...options, env: pinnedTo(at.gitDir) });
  const back = () => restoreEntries(pinned, at, entries).catch(() => undefined);
  const midway = () => {
    const going = inTheMiddle(at.gitDir, true);
    return going ? new ApiError(CHECKOUT_MESSAGES.mid(going)) : null;
  };
  const left = async () => ((await onBranchStill(pinned, at)) ? null : new ApiError(CHECKOUT_MESSAGES.notOn(branch)));
  const refusal = async () => {
    const elsewhere = await left();
    if (elsewhere) return elsewhere;
    return (await whereIs(pinned, root)).tip === tip ? null : new ApiError(CHECKOUT_MESSAGES.moved(branch));
  };
  // A merge begun since has its own card staged, which Featra's would take the place of.
  const begun = midway();
  if (begun) throw begun;
  await putEntries(pinned, root, [...entries.values()].flat());
  try {
    const early = (await left()) ?? midway();
    if (early) throw early;
    const subject = `commit: ${message.split("\n", 1)[0] ?? ""}`;
    const moving = ["update-ref", "-m", subject, `refs/heads/${branch}`, commit, tip];
    const r = await moveRefs(pinned, root, moving, LOCK_WAITS, at.common);
    if (r.code !== 0) throw (await refusal()) ?? failedRun(moving, r);
  } catch (err) {
    await back();
    throw err;
  }
  const stayed = await onBranchStill(pinned, at).catch(() => true);
  if (!stayed) await back();
  return stayed;
}

/** The tree to commit, what the checkout's index takes for it, and the paths whose other staged text wasn't Featra's. */
async function treeOf(git: Must, at: Checkout, own: Entries, env: Record<string, string>) {
  const { root, tip, tree, gitDir, hooks, files } = at;
  const hooked = mayRun(hooks, "pre-commit");
  // For a hook, a copy of the checkout's index: it keeps what git knows of its files, so the hook's git reads none again.
  if (hooked) await copyFile(join(gitDir, "index"), env["GIT_INDEX_FILE"] ?? "").catch(() => undefined);
  const [has] = await Promise.all([
    treeEntries(git, root, tip, [...own.keys()]),
    out(git, root, ["read-tree", "--reset", "-i", tip], { env }),
  ]);
  // The branch moved while the checkout was read.
  if (String([...has]) !== String([...tree])) throw new ApiError(CHECKOUT_MESSAGES.moved(at.branch));
  await putEntries(git, root, [...own.values()].flat(), env);
  if (hooked) await runHook(git, root, hooks, "pre-commit", { env });
  const { final, left } = hooked ? await settle(git, root, own, files, env) : { final: own, left: [] };
  const built = (await out(git, root, ["write-tree"], { env })).trim();
  return { built, left, entries: hooked ? await withHooked(git, at, built, final) : final };
}

/**
 * Commits the files `at` was read for, and only them and what the user's hooks stage, on the branch of `at`, or throws with it unmoved.
 * Says in the log when the disk has another version of one by then. Files the branch has already make no commit.
 */
export async function commitFiles(git: Must, at: Checkout, message: string): Promise<Committed> {
  const { root, tip, tree, hooks, files, blobs } = at;
  const index = join(at.gitDir, `featra-checkout-${process.pid}-${Date.now()}.index`);
  const env = { GIT_INDEX_FILE: index };
  try {
    const mode = (path: string) => (tree.get(path)?.[0]?.startsWith("100755") ? "100755" : "100644");
    const own: Entries = new Map(files.map((f, i) => [f.path, [`${mode(f.path)} ${blobs[i] ?? ""} 0\t${f.path}`]]));
    const { built, left, entries } = await treeOf(git, at, own, env);
    if (built === at.tipTree) {
      await putEntries(git, root, [...own.values()].flat());
      return { commit: tip, stayed: true };
    }
    const said = await messageOf(git, at, message, env);
    // Which key and format to sign with, `commit-tree` reads from the user's settings; whether to, it doesn't.
    const signed = at.signs ? ["-S"] : [];
    const commit = (await out(git, root, ["commit-tree", ...signed, built, "-p", tip], { input: said })).trim();
    for (const { path } of files) {
      if ((await onDisk(join(root, path))) === null) throw new ApiError(CHECKOUT_MESSAGES.deleted(path));
    }
    const stayed = await publish(git, at, commit, said, entries);
    // The commit is made: as with `git commit`, what this hook answers changes nothing.
    await runHook(git, root, hooks, "post-commit").catch(() => undefined);
    for (const { path, text } of files) {
      const now = await onDisk(join(root, path));
      if (left.includes(path) || (now !== null && !sameCard(now, text.toString()))) leftUncommitted(root, path);
    }
    return { commit, stayed };
  } finally {
    removeLater(index);
  }
}
