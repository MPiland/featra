/**
 * Whether the base branch reverted what a merge brought it (BUG-124, ADR 0037), told from the files, so also for a
 * squash or rebase merge and whatever the revert's commit says. When no later commit of the base touches the merge's
 * files, it is kept: one `git log` tells. Else the base has the work when merging it once more changes nothing, and
 * lacks it when taking it out once more changes nothing: that is certain. In between, as after a later edit of the same
 * lines, the merge's own later commits on the base tell: the last of them that is clear. That, or a commit that names
 * the merge as reverted, makes a revert likely, not certain. A git that fails, or an answer that isn't clear, never
 * says "reverted". Card files don't count. Changes no ref and no checkout.
 */
import { CARDS_DIR } from "@featra/work-format";
import { failed, type GitOptions, type Run } from "./git-run.ts";

/** What was merged: its `head`, the commit `merge` that put it on the base, where that is known, and its branch's `tip`. */
export interface Landed {
  head: string;
  merge?: string | undefined;
  tip: string;
}

/** The base reverted `merge`, which brought it `head`; `seems` when that is likely, not certain. */
export interface Reverted {
  seems: boolean;
  merge: string;
  head: string;
}

/** A merge's tree, and the files outside the cards that conflict in it, which hold git's conflict marks there. */
export interface Joined {
  tree: string;
  conflicts: string[];
}

/** A commit of the base's own line, with the files outside the cards it changed on that line. */
interface Step {
  id: string;
  parents: string[];
  files: string[];
}

/** How many later commits to the feature's own files are looked at before the answer counts as unclear. */
export const REVERT_LOOKS = 20;
/** How many answers are remembered: the oldest goes first. */
const REMEMBERED = 500;

/** Who the commits that only give a merge its base are by: they reach no branch, and the same ones come out again. */
const BY = ["AUTHOR", "COMMITTER"].map((who) => ({
  [`GIT_${who}_NAME`]: "Featra",
  [`GIT_${who}_EMAIL`]: "featra@localhost",
  [`GIT_${who}_DATE`]: "2000-01-01T00:00:00Z",
}));
const AS = { ...BY[0], ...BY[1] };

const isWork = (path: string) => !path.startsWith(`${CARDS_DIR}/`);
const lines = (out: string) => out.split(/\r?\n/).filter(Boolean);
const names = (out: string) => out.split("\0").filter(Boolean);

/** Asks for the answer to a key once, unless that fails. */
function remembering<T>() {
  const known = new Map<string, { answer: T }>();
  return async (key: string, ask: () => Promise<T>): Promise<T> => {
    const was = known.get(key);
    if (was) return was.answer;
    const answer = await ask();
    const [oldest] = known.keys();
    if (known.size >= REMEMBERED && oldest !== undefined) known.delete(oldest);
    known.set(key, { answer });
    return answer;
  };
}

/** What names the question whether `main` has the work of `merge`. */
const hasKey = (merge: string, { head, tip }: Landed, main: string) => [merge, head, tip, main].join(" ");

export function createRevertJudge(
  git: (top: string, args: string[], options?: GitOptions) => Promise<Run>,
  log: (message: string) => void = () => {},
) {
  const verdict = remembering<Reverted | string | null>();
  const presence = remembering<boolean | null>();
  const said = new Set<string>();
  /** Logs why it isn't known whether what `head` brought was reverted, once for each reason. */
  function unclear(head: string, why: string) {
    const line = `Couldn't tell whether ${head} was reverted after its merge: ${why}`;
    if (!said.has(line)) log(line);
    said.add(line);
  }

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
    return { tree, conflicts: [...new Set(files)].filter(isWork) };
  }

  /** A commit of `tree` right after `parent`. */
  const after = (top: string, parent: string, tree: string) =>
    must(top, ["commit-tree", `${tree}^{tree}`, "-p", parent, "-m", "x"], { env: AS });

  /** The merge of what `from` became in `theirs` into `ours`. */
  const bring = async (top: string, from: string, ours: string, theirs: string) =>
    join(top, await after(top, from, ours), await after(top, from, theirs));

  /** The files outside the cards that differ between two commits or trees. */
  const changed = async (top: string, from: string, to: string) =>
    names(await must(top, ["diff-tree", "-r", "--name-only", "--no-renames", "-z", from, to])).filter(isWork);

  /** Whether `merged` leaves the files of `commit` as they are, but for cards. */
  const changesNothing = async (top: string, { tree, conflicts }: Joined, commit: string) =>
    conflicts.length === 0 && (await changed(top, tree, `${commit}^{tree}`)).length === 0;

  /** Whether `commit` has the work from `base` to `head`, or lacks all of it; null in between. */
  async function hasWork(top: string, base: string, { head, tip }: Landed, commit: string): Promise<boolean | null> {
    const has = async (work: string, where: string) => changesNothing(top, await bring(top, base, where, work), where);
    if (await has(head, commit)) return true;
    // The branch went on from the merged work, and the base got that by hand.
    if (tip !== head && tip !== commit && (await has(head, tip)) && (await has(tip, commit))) return true;
    return (await changesNothing(top, await bring(top, head, commit, base), commit)) ? false : null;
  }

  /** The commits of `main`'s own line since `from`, the newest first. */
  async function stepsOf(top: string, from: string, main: string): Promise<Step[]> {
    const own = ["log", "--first-parent", "--diff-merges=first-parent", "--no-renames", "--name-only", "-z"];
    const out = await must(top, [...own, "--format=%x01%H %P", `${from}..${main}`]);
    return out.split("\x01").flatMap((step) => {
      const [ids = "", ...files] = step.split("\0").map((f) => f.replace(/^\n/, ""));
      const [id, ...parents] = ids.split(" ").filter(Boolean);
      return id === undefined ? [] : [{ id, parents, files: files.filter((f) => f !== "" && isWork(f)) }];
    });
  }

  /** The commit of `main`'s own line that brought it `head`; null when `main` hasn't got it so. */
  async function mergeOf(top: string, head: string, own: Step[], main: string): Promise<string | null> {
    if (!(await isIn(top, head, main))) return null;
    const on = new Set(own.map((s) => s.id));
    return (
      lines(await must(top, ["rev-list", "--ancestry-path", `${head}..${main}`])).findLast((c) => on.has(c)) ?? null
    );
  }

  /** Whether the base, neither with all of the work nor without, reverted `merge`; a string says why that isn't clear. */
  async function likely(top: string, base: string, landed: Landed, merge: string, later: string[], main: string) {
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

  /** How `main` reverted what was `landed`; null when it didn't, a string why that isn't clear. */
  async function judge(top: string, landed: Landed, main: string): Promise<Reverted | string | null> {
    const { head } = landed;
    if (head === main || landed.merge === main) return null;
    const given = landed.merge !== undefined && (await isIn(top, landed.merge, main)) ? landed.merge : null;
    const own = await stepsOf(top, given === null ? head : `${given}^1`, main);
    const merge = given ?? own.find((s) => s.parents[1] === head)?.id ?? (await mergeOf(top, head, own, main));
    if (merge === null || merge === main) return null;
    const at = own.findIndex((s) => s.id === merge);
    // A merge commit says what it changed on the base's own line; of a squash or a rebase, the branch does.
    const step = own[at]?.parents[1] === undefined ? null : own[at];
    const touched = (files: ReadonlySet<string>) =>
      own.slice(0, at < 0 ? undefined : at).flatMap((s) => (s.files.some((f) => files.has(f)) ? [s.id] : []));
    const mine = new Set(step?.files);
    if (step && touched(mine).length === 0) return null;
    if (merge === head) return "it was merged without a merge commit";
    const base = await baseOf(top, head, `${merge}^1`);
    if (base === head) return "it had no commits of its own";
    const later = touched(new Set(await changed(top, base, head)));
    if (at >= 0 && later.length === 0) return null;
    // As they all were just before the merge: whatever a merge makes of a file renamed or binary, it was taken out.
    const same = step && !(await changed(top, `${merge}^1`, main)).some((f) => mine.has(f));
    const has = await presence(hasKey(merge, landed, main), async () => !same && hasWork(top, base, landed, main));
    if (has === true) return null;
    const reverted = has === false || (await likely(top, base, landed, merge, later, main));
    return reverted === true ? { seems: has === null, merge, head } : reverted === false ? null : reverted;
  }

  const forked = (top: string, { merge, head }: Pick<Reverted, "merge" | "head">) => baseOf(top, head, `${merge}^1`);

  return {
    /** How `main` reverted what was `landed`; null when it didn't, or that isn't known, which is logged. */
    async of(top: string, landed: Landed, main: string): Promise<Reverted | null> {
      try {
        const found = await verdict([landed.head, landed.merge, landed.tip, main].join(" "), () =>
          judge(top, landed, main),
        );
        if (typeof found !== "string") return found;
        unclear(landed.head, found);
      } catch (err) {
        unclear(landed.head, err instanceof Error ? err.message : String(err));
      }
      return null;
    },

    /** Whether `main` has all of the work `gone` took out, or lacks all of it; null in between, or when git can't tell. */
    async has(top: string, gone: Reverted, tip: string, main: string): Promise<boolean | null> {
      const { merge, head } = gone;
      try {
        return await presence(hasKey(merge, { head, tip }, main), async () =>
          hasWork(top, await forked(top, gone), { head, tip }, main),
        );
      } catch (err) {
        unclear(head, err instanceof Error ? err.message : String(err));
        return null;
      }
    },

    /**
     * `main` and the branch at `tip` brought together with the whole feature in them. A plain merge of a base that has
     * the merged commits in its history keeps them out. So unless the branch has all of the work, and what the two
     * share doesn't, the base is taken with the work put back first. What conflicts holds git's marks in the tree.
     */
    async rejoin(top: string, gone: Reverted, tip: string, main: string): Promise<Joined> {
      const { merge, head } = gone;
      const met = await baseOf(top, tip, main);
      if (await isIn(top, met, `${merge}^1`)) return join(top, tip, main);
      const base = await forked(top, gone);
      const landed = { head, tip };
      if ((await hasWork(top, base, landed, met)) !== true && (await hasWork(top, base, landed, tip)) === true)
        return join(top, tip, main);
      const back = await bring(top, base, main, head);
      const both = await join(top, tip, await after(top, main, back.tree));
      return { tree: both.tree, conflicts: [...new Set([...back.conflicts, ...both.conflicts])] };
    },
  };
}

export type RevertJudge = ReturnType<typeof createRevertJudge>;
