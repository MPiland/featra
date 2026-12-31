/**
 * Whether the base branch reverted what a merge brought it (BUG-124, ADR 0037), told from the files, so also for a
 * squash or rebase merge and whatever the revert's commit says. When no later commit of the base touches the merge's
 * files, it is kept: one `git log` tells. Else the base has the work when merging it once more changes nothing, and
 * lacks it when taking it out once more changes nothing: that is certain. In between, as after a later edit of the same
 * lines, the merge's own later commits on the base tell: the last of them that is clear. That, or a commit that names
 * the merge as reverted, makes a revert likely, not certain. A git that fails, or an answer that isn't clear, never
 * says "reverted". Card files don't count. Changes no ref and no checkout.
 */
import { CARDS_DIR, errorMessage } from "@featra/work-format";
import { failed, type GitOptions, type Run } from "./git-run.ts";
import { createRevertDoubt, type Brought } from "./revert-doubt.ts";
import { createRevertLines, type Work } from "./revert-lines.ts";
import { remembering } from "./remembering.ts";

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
  /** What the base had of the feature can't be told, so Create PR can't bring it back: only a commit on the base can. */
  unsure?: true;
  /** Create PR brought it back, and the branch took that out again since: merging it would delete the base's files. */
  undone?: true;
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

/** An answer about `main`, and the files it goes by. */
interface Answered {
  main: string;
  found: Reverted | string | null;
  files: ReadonlySet<string>;
}

/** What names the question whether `main` has the work of `merge`. */
const hasKey = (merge: string, { head, tip }: Landed, main: string) => [merge, head, tip, main].join(" ");

export function createRevertJudge(
  git: (top: string, args: string[], options?: GitOptions) => Promise<Run>,
  log: (message: string) => void = () => {},
) {
  const verdict = remembering<Reverted | string | null>();
  /** The last answer about each merge, which holds until one of its files changes. */
  const last = new Map<string, Answered>();
  const steps = remembering<Step[]>();
  const commits = remembering<string>();
  const presence = remembering<boolean | null>();
  const differs = remembering<string[]>();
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
    commits(`${parent} ${tree}`, () =>
      must(top, ["commit-tree", `${tree}^{tree}`, "-p", parent, "-m", "x"], { env: AS }),
    );

  /** The merge of what `from` became in `theirs` into `ours`. */
  const bring = async (top: string, from: string, ours: string, theirs: string) =>
    join(top, await after(top, from, ours), await after(top, from, theirs));

  /** The files outside the cards that differ between two commits or trees. */
  const changed = (top: string, from: string, to: string) =>
    differs(`${from} ${to}`, async () =>
      names(await must(top, ["diff-tree", "-r", "--name-only", "--no-renames", "-z", from, to])).filter(isWork),
    );
  const linesHave = createRevertLines({ must, changed, looks: REVERT_LOOKS });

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
  const stepsOf = (top: string, from: string, main: string) =>
    steps(`${from} ${main}`, () => readSteps(top, from, main));
  async function readSteps(top: string, from: string, main: string): Promise<Step[]> {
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

  /**
   * Whether the base, neither with all of the `work` nor without, reverted `merge`; a string says why that isn't clear.
   * Where git can't tell of a commit, the lines do (revert-lines.ts).
   */
  async function likely(top: string, landed: Landed, merge: string, later: string[], main: string, work: Work) {
    let whole = later.length > REVERT_LOOKS ? null : merge;
    for (const commit of later.slice(0, REVERT_LOOKS)) {
      const key = hasKey(merge, landed, commit);
      const merged = await presence(key, () => hasWork(top, work.without, landed, commit));
      const there = merged ?? (await linesHave(top, work, commit));
      if (there === false) return true;
      if (there === null) continue;
      whole = commit;
      break;
    }
    if (whole === null) return `more than ${REVERT_LOOKS} later commits changed the same files`;
    const named = ["rev-list", "--max-count=1", "--fixed-strings", `--grep=This reverts commit ${merge}`];
    return (await must(top, [...named, `${whole}..${main}`])) !== "";
  }

  /** The commit of the base before `step` brought it `work`; of a rebase, before the first of its commits. */
  async function before(top: string, step: Step, work: string[], base: string, head: string): Promise<string | null> {
    if (step.parents[1] !== undefined || work.every((f) => step.files.includes(f))) return `${step.id}^1`;
    if (!work.some((f) => step.files.includes(f))) return null;
    const n = await must(top, ["rev-list", "--count", "--no-merges", `${base}..${head}`]);
    return (await must(top, ["rev-list", "--first-parent", "-1", `--skip=${n}`, step.id])) || null;
  }

  /**
   * How `main` reverted what was `landed`; null when it didn't, a string why that isn't clear. `files` gets those the
   * answer goes by.
   */
  async function judge(top: string, landed: Landed, main: string, files: Set<string>) {
    const { head } = landed;
    if (head === main || landed.merge === main) return null;
    const given = landed.merge !== undefined && (await isIn(top, landed.merge, main)) ? landed.merge : null;
    const own = await stepsOf(top, given === null ? head : `${given}^1`, main);
    const merge = given ?? own.find((s) => s.parents[1] === head)?.id ?? (await mergeOf(top, head, own, main));
    if (merge === null || merge === main) return null;
    const at = own.findIndex((s) => s.id === merge);
    // A merge commit says what it changed on the base's own line; of a squash or a rebase, the branch does.
    const step = own[at]?.parents[1] === undefined ? null : own[at];
    const touched = (which: ReadonlySet<string>) =>
      own.slice(0, at < 0 ? undefined : at).flatMap((s) => (s.files.some((f) => which.has(f)) ? [s.id] : []));
    for (const f of step?.files ?? []) files.add(f);
    if (step && touched(files).length === 0) return null;
    if (merge === head && landed.merge === undefined) return "it was merged without a merge commit";
    const base = await baseOf(top, head, `${merge}^1`);
    if (base === head) return "it had no commits of its own";
    const work = await changed(top, base, head);
    const mine = new Set(step ? step.files : work);
    for (const f of work) files.add(f);
    const later = touched(new Set(work));
    if (at >= 0 && later.length === 0) return null;
    // As they all were just before the merge: whatever a merge makes of a file renamed or binary, it was taken out.
    const was = own[at] ? await before(top, own[at], work, base, head) : null;
    const same = was !== null && !(await changed(top, was, main)).some((f) => mine.has(f));
    const key = hasKey(merge, landed, main);
    // Also when `still` asked first and got no clear answer, as with a file that git takes for one of the feature's.
    const has = same ? presence.know(key, false) : await presence(key, () => hasWork(top, base, landed, main));
    if (has === true) return null;
    const reverted =
      has === false ||
      (await likely(top, landed, merge, later, main, { before: was ?? base, without: base, work: head, files: work }));
    return reverted === true ? { seems: has === null, merge, head } : reverted === false ? null : reverted;
  }

  /** `judge`, or its last answer when `main` only went on since with commits to other files. */
  async function answer(top: string, landed: Landed, main: string): Promise<Reverted | string | null> {
    const key = [landed.head, landed.merge, landed.tip].join(" ");
    const was = last.get(key);
    if (was?.files.size) {
      const since = await stepsOf(top, was.main, main);
      if (since.at(-1)?.parents[0] === was.main && !since.some((s) => s.files.some((f) => was.files.has(f)))) {
        last.set(key, { ...was, main });
        return was.found;
      }
    }
    const files = new Set<string>();
    const found = await judge(top, landed, main, files);
    last.set(key, { main, found, files });
    return found;
  }

  /** `answer`, remembered for `main`; undefined when it isn't clear, which is logged. */
  async function ask(top: string, landed: Landed, main: string): Promise<Reverted | null | undefined> {
    try {
      const key = [landed.head, landed.merge, landed.tip, main].join(" ");
      const found = await verdict(key, () => answer(top, landed, main));
      if (typeof found !== "string") return found;
      unclear(landed.head, found);
    } catch (err) {
      unclear(landed.head, errorMessage(err));
    }
    return undefined;
  }

  const doubted = createRevertDoubt({
    must,
    changed,
    steps: stepsOf,
    baseOf,
    has: (top, without, work, at) =>
      presence([without, work, at].join(" "), () => hasWork(top, without, { head: work, tip: work }, at)),
    lines: linesHave,
    looks: REVERT_LOOKS,
  });

  const forked = (top: string, { merge, head }: Pick<Reverted, "merge" | "head">) => baseOf(top, head, `${merge}^1`);

  return {
    /** How `main` reverted what was `landed`; null when it didn't, or that isn't clear, which is logged. */
    of: async (top: string, landed: Landed, main: string): Promise<Reverted | null> =>
      (await ask(top, landed, main)) ?? null,

    /** How `main` stands without the work of `gone`; null once it has it, not while that isn't clear. */
    async still(top: string, gone: Reverted, tip: string, main: string): Promise<Reverted | null> {
      const { merge, head, seems } = gone;
      const landed = { merge, head, tip };
      const has = await presence(hasKey(merge, landed, main), async () =>
        hasWork(top, await forked(top, gone), landed, main),
      ).catch((err: unknown) => unclear(head, errorMessage(err)));
      if (has === true) return null;
      // Neither: main may have got it back and changed it since.
      const found = has === null ? await ask(top, landed, main) : undefined;
      return found === null ? null : { merge, head, seems: has === false ? false : (found?.seems ?? true) && seems };
    },

    /** Whether `commit` changed a file outside the cards, on the base's own line. */
    brings: async (top: string, commit: string): Promise<boolean> =>
      (await changed(top, `${commit}^1`, commit)).length > 0,

    /**
     * How `main` reverted `had`, which its history says it got with the card at `path`. When that isn't clear, it is
     * `unsure` once something says that it may have (revert-doubt.ts).
     */
    async lost(top: string, had: Reverted, at: Omit<Brought, "merge" | "to">): Promise<Reverted | null> {
      const [{ merge, head }, { tip, main }] = [had, at];
      const found = had.unsure ? undefined : await ask(top, { merge, head, tip }, main);
      if (found !== undefined) return found;
      const doubt = await doubted(top, { ...at, merge, to: had.unsure ? null : merge });
      return doubt ? { merge, head, seems: true, unsure: true } : null;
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
