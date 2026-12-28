/**
 * Whether the base branch reverted what a merge brought it (BUG-124, ADR 0037), told from the files, so also for a
 * squash or rebase merge and whatever the revert's commit says. The base has the work when merging it once more changes
 * nothing, and lacks it when taking it out once more changes nothing: that is certain. In between, as after a later
 * edit of the same lines, the merge's own later commits on the base tell: the last of them that is clear. That, or a
 * commit that names the merge as reverted, makes a revert likely, not certain. A git that fails, or an answer that
 * isn't clear, never says "reverted". Card files don't count. Changes no ref and no checkout.
 */
import { CARDS_DIR } from "@featra/work-format";
import { failed, type GitOptions, type Run } from "./git-run.ts";

/**
 * What was merged: its `head`, the commit `merge` that put it on the base, where that is known, and its branch's `tip`.
 * Where it isn't, `card` is the file of the feature's card: it tells an earlier merge of the same branch, before its late
 * commits came in, from one of a branch it was made on.
 */
export interface Landed {
  head: string;
  merge?: string | undefined;
  tip: string;
  card?: string | undefined;
}

/** The base reverted `merge`, which brought it `head`; `seems` when that is likely, not certain. */
export interface Reverted {
  seems: boolean;
  merge: string;
  head: string;
}

/**
 * `kept`: not reverted, or not known to be. `back`: it was, and bringing the branch back would change nothing in the
 * base, so the base has all of it there is.
 */
export type Verdict = "kept" | "back" | Reverted;

/** A merge's tree, and the files outside the cards that conflict in it. */
export interface Joined {
  tree: string;
  conflicts: string[];
}

/** How many later commits to the feature's own files are looked at before the answer counts as unclear. */
export const REVERT_LOOKS = 20;
/** How many answers are remembered. */
const REMEMBERED = 200;

/** Who the commits that only give a merge its base are by: they reach no branch, and the same ones come out again. */
const BY = ["AUTHOR", "COMMITTER"].map((who) => ({
  [`GIT_${who}_NAME`]: "Featra",
  [`GIT_${who}_EMAIL`]: "featra@localhost",
  [`GIT_${who}_DATE`]: "2000-01-01T00:00:00Z",
}));
const AS = { ...BY[0], ...BY[1] };

export const isCardFile = (path: string) => path.startsWith(`${CARDS_DIR}/`);
const lines = (out: string) => out.split(/\r?\n/).filter(Boolean);
const names = (out: string) => out.split("\0").filter(Boolean);

export function createRevertJudge(
  git: (top: string, args: string[], options?: GitOptions) => Promise<Run>,
  log: (message: string) => void = () => {},
) {
  const known = new Map<string, Verdict>();
  const said = new Set<string>();

  async function must(top: string, args: string[], options?: GitOptions): Promise<string> {
    const r = await git(top, args, options);
    if (r.code !== 0) throw failed(`git ${args[0] ?? ""}`, r);
    return r.stdout.trim();
  }
  const baseOf = (top: string, a: string, b: string) => must(top, ["merge-base", a, b]);
  async function isIn(top: string, a: string, b: string): Promise<boolean> {
    const r = await git(top, ["merge-base", "--is-ancestor", a, b]);
    if (r.code > 1) throw failed("git merge-base", r);
    return r.code === 0;
  }

  /** The merge of `theirs` into `ours`, with the tree also where files conflict. */
  async function join(top: string, ours: string, theirs: string): Promise<Joined> {
    const r = await git(top, ["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", ours, theirs]);
    if (r.code !== 0 && r.code !== 1) throw failed("git merge-tree", r);
    const [tree = "", ...files] = names(r.stdout);
    return { tree, conflicts: [...new Set(files)].filter((f) => !isCardFile(f)) };
  }

  /** A commit of `tree` right after `parent`. */
  const after = (top: string, parent: string, tree: string) =>
    must(top, ["commit-tree", `${tree}^{tree}`, "-p", parent, "-m", "x"], { env: AS });

  /** The merge of what `from` became in `theirs` into `ours`. */
  const bring = async (top: string, from: string, ours: string, theirs: string) =>
    join(top, await after(top, from, ours), await after(top, from, theirs));

  /** Whether `merged` leaves the files of `commit` as they are, but for cards. */
  async function changesNothing(top: string, { tree, conflicts }: Joined, commit: string): Promise<boolean> {
    if (conflicts.length > 0) return false;
    const rest = ["--", ".", `:(top,exclude,literal)${CARDS_DIR}`];
    return (await must(top, ["diff-tree", "-r", "--name-only", tree, `${commit}^{tree}`, ...rest])) === "";
  }

  /** Whether `commit` has the work from `base` to `head`, or lacks all of it; null in between. */
  async function hasWork(top: string, base: string, { head, tip }: Landed, commit: string): Promise<boolean | null> {
    const has = async (work: string, where: string) => changesNothing(top, await bring(top, base, where, work), where);
    if (await has(head, commit)) return true;
    // The branch went on from the merged work, and the base got that by hand.
    if (tip !== head && tip !== commit && (await has(head, tip)) && (await has(tip, commit))) return true;
    return (await changesNothing(top, await bring(top, head, commit, base), commit)) ? false : null;
  }

  /** The commit of `main`'s own line that brought it `head`; null when `main` hasn't got it so. */
  async function mergeOf(top: string, { head, merge }: Landed, main: string): Promise<string | null> {
    if (merge !== undefined && (await isIn(top, merge, main))) return merge;
    if (!(await isIn(top, head, main))) return null;
    const own = new Set(lines(await must(top, ["rev-list", "--first-parent", `${head}..${main}`])));
    return (
      lines(await must(top, ["rev-list", "--ancestry-path", `${head}..${main}`])).findLast((c) => own.has(c)) ?? null
    );
  }

  /** Whether `main`, neither with all of the work nor without, reverted `merge`; a string says why that isn't clear. */
  async function likely(top: string, base: string, landed: Landed, merge: string, main: string) {
    const changed = await must(top, ["diff-tree", "-r", "--name-only", "--no-renames", "-z", base, landed.head]);
    const files = names(changed).filter((f) => !isCardFile(f));
    const which = ["--literal-pathspecs", "rev-list", "--first-parent", `--max-count=${REVERT_LOOKS + 1}`, "--stdin"];
    const later = lines(await must(top, which, { input: [main, `^${merge}`, "--", ...files, ""].join("\n") }));
    let whole = later.length > REVERT_LOOKS ? null : merge;
    // The newest has the files as `main` has them, which is what isn't clear.
    for (const commit of later.slice(1, REVERT_LOOKS)) {
      const has = await hasWork(top, base, landed, commit);
      if (has === false) return true;
      if (has === null) continue;
      whole = commit;
      break;
    }
    if (whole === null) return `more than ${REVERT_LOOKS} later commits changed the same files`;
    const named = ["rev-list", "--max-count=1", "--fixed-strings", `--grep=This reverts commit ${merge}`];
    return (await must(top, [...named, `${whole}..${main}`])) !== "";
  }

  /**
   * `main` and the branch at `tip` brought together with the whole feature in them. A plain merge of a base that has
   * the merged commits in its history keeps them out, so the base is taken with the work put back first; not when the
   * branch took the revert in and has work of the feature again: someone brought it back there.
   */
  async function rejoin(top: string, { merge, head, tip }: Reverted & { tip: string }, main: string): Promise<Joined> {
    const met = await baseOf(top, tip, main);
    if (await isIn(top, met, `${merge}^1`)) return join(top, tip, main);
    const base = await baseOf(top, head, `${merge}^1`);
    const landed = { head, tip };
    if ((await hasWork(top, base, landed, met)) !== true && (await hasWork(top, base, landed, tip)) !== false)
      return join(top, tip, main);
    const back = await bring(top, base, main, head);
    return back.conflicts.length > 0 ? back : join(top, tip, await after(top, main, back.tree));
  }

  /** What an earlier merge of the same branch brought `main`; null when there is none, or it isn't known to be one. */
  async function earlier(top: string, { head, merge, tip, card }: Landed, main: string): Promise<Landed | null> {
    const last = merge === undefined && card !== undefined ? await mergeOf(top, { head, tip }, main) : null;
    if (last === null || last === head) return null;
    const before = await baseOf(top, head, `${last}^1`);
    const first = before === head ? null : await mergeOf(top, { head: before, tip }, main);
    if (first === null) return null;
    const own = await must(top, ["rev-list", "--max-count=1", before, `^${first}^1`, "--", `:(top,literal)${card}`]);
    return own === "" ? null : { head: before, tip, card };
  }

  /** The verdict on the last merge that isn't simply kept, or why there is none. */
  async function judge(top: string, landed: Landed, main: string): Promise<Verdict | { unclear: string }> {
    const found = await judgeMerge(top, landed, main);
    const before = found === "kept" ? await earlier(top, landed, main) : null;
    return before ? judge(top, before, main) : found;
  }

  async function judgeMerge(top: string, landed: Landed, main: string): Promise<Verdict | { unclear: string }> {
    const merge = await mergeOf(top, landed, main);
    if (merge === null || merge === main) return "kept";
    if (merge === landed.head) return { unclear: "it was merged without a merge commit" };
    const base = await baseOf(top, landed.head, `${merge}^1`);
    if (base === landed.head) return { unclear: "it had no commits of its own" };
    const has = await hasWork(top, base, landed, main);
    if (has === true) return "kept";
    const seems = has === null;
    const reverted = seems ? await likely(top, base, landed, merge, main) : true;
    if (typeof reverted === "string") return { unclear: reverted };
    if (!reverted) return "kept";
    const found = { seems, merge, head: landed.head };
    const back = await rejoin(top, { ...found, tip: landed.tip }, main);
    return (await changesNothing(top, back, main)) ? "back" : found;
  }

  return {
    rejoin,

    /** Whether `main` reverted what was `landed`; asked of git once for the same commits, unless git failed. */
    async of(top: string, landed: Landed, main: string): Promise<Verdict> {
      const key = [landed.head, landed.merge ?? landed.card ?? "", landed.tip, main].join(" ");
      const before = known.get(key);
      if (before !== undefined) return before;
      const unclear = (why: string) => {
        const line = `Couldn't tell whether ${main} reverted ${landed.head}: ${why}`;
        if (!said.has(line)) log(line);
        said.add(line);
      };
      try {
        const found = await judge(top, landed, main);
        const verdict = typeof found === "object" && "unclear" in found ? "kept" : found;
        if (typeof found === "object" && "unclear" in found) unclear(found.unclear);
        if (known.size >= REMEMBERED) known.clear();
        known.set(key, verdict);
        return verdict;
      } catch (err) {
        unclear(err instanceof Error ? err.message : String(err));
        return "kept";
      }
    },
  };
}

export type RevertJudge = ReturnType<typeof createRevertJudge>;
