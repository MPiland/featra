/**
 * Whether a base may have reverted a feature although nothing tells what it had of it (BUG-124, ADR 0037): it got the
 * feature by moving up to the branch, or by a rebase. Two things say so. The last of its later commits that tells
 * whether it has the feature's work lacks it, whatever else changed the same files (BUG-138, revert-lines.ts): files
 * alone could be ones the feature tried and dropped, or deleted since. Or a commit that says it reverts another took out
 * what never came back: it put a file back as it was before, or names a commit that came with the feature.
 */
import { revertedIn } from "./feature-undone.ts";
import { remembering } from "./remembering.ts";
import type { RevertLines, Work } from "./revert-lines.ts";

/** What the judge has for it (revert-judge.ts). */
export interface DoubtDeps {
  must: (top: string, args: string[]) => Promise<string>;
  /** The files outside the cards that differ between two commits. */
  changed: (top: string, from: string, to: string) => Promise<string[]>;
  /** `main`'s own commits since `from`, the newest first, with the files outside the cards that each changed. */
  steps: (top: string, from: string, main: string) => Promise<{ id: string; files: string[] }[]>;
  baseOf: (top: string, a: string, b: string) => Promise<string>;
  /** Whether `at` has what changed from `without` to `work`; null in between. */
  has: (top: string, without: string, work: string, at: string) => Promise<boolean | null>;
  /** The same by the lines of the work's files. */
  lines: RevertLines;
  /** How many commits are looked at that say they revert something, and how many that changed the feature's files. */
  looks: number;
}

/** What `main` got with its commit `merge`, up to `to` where that is known, of the branch that is at `tip`. */
export interface Brought {
  merge: string;
  to: string | null;
  tip: string;
  main: string;
  /** The feature's card file. */
  path: string;
}

/**
 * The feature's files, and the `work` in those surely its own, which `main` had at its commit `after`. `out`: it was
 * taken out up to there already.
 */
interface Had {
  all: string[];
  work: Work;
  after: string;
  out?: boolean;
}

/** How a line starts that git or GitHub writes in a commit that reverts another. */
const REVERTS = '^(This reverts commit [0-9a-f]|Reverts .*#[0-9]|Revert ")';

export function createRevertDoubt({ must, changed, steps, baseOf, has, lines, looks }: DoubtDeps) {
  const doubts = remembering<boolean>();

  /** The own line of `at` since before `merge`, the newest first. */
  const lineOf = async (top: string, merge: string, at: string) =>
    (await must(top, ["rev-list", "--first-parent", `${merge}^1..${at}`])).split(/\r?\n/);

  /**
   * The last commit of the feature's card up to `at`: the feature's own while it is in progress. A revert can put the
   * card back too, and says nothing here.
   */
  async function lastCard(top: string, { merge, path }: Brought, at: string): Promise<string> {
    const own = ["--first-parent", "--extended-regexp", "--invert-grep", `--grep=${REVERTS}`];
    return (await must(top, ["rev-list", "-1", ...own, `${merge}^1..${at}`, "--", `:(top,literal)${path}`])) || merge;
  }

  /**
   * The feature's files, as far as is known, and its work. When `main` was moved up to the branch they came up to the
   * last commit on the line of both, whatever either got since: `met`. The branch's own commits up to there tell nothing
   * by themselves: it may have dropped a file and written it anew. But up to the card's last commit there the work is
   * surely the feature's own. When `met` has none of that, the branch was moved up to `main` after it was taken out.
   * After a rebase the files are those that the branch changed too, or else all that `main` changed since.
   */
  async function filesOf(top: string, what: Brought): Promise<Had> {
    const { merge, to, tip, main } = what;
    const before = `${merge}^1`;
    const upTo = async (at: string) => [...new Set((await steps(top, before, at)).flatMap((s) => s.files))];
    /** The work at `at` in those of `files` that it changed. */
    const workAt = async (at: string, files: string[]): Promise<Work> => {
      const differ = new Set(await changed(top, before, at));
      return { before, without: before, work: at, files: files.filter((f) => differ.has(f)) };
    };
    const branch = new Set(await lineOf(top, merge, tip));
    const met = to ?? (branch.has(merge) ? (await lineOf(top, merge, main)).find((c) => branch.has(c)) : undefined);
    if (met !== undefined) {
      const all = await upTo(met);
      if (to !== null) return { all, work: await workAt(met, all), after: met };
      const card = await lastCard(top, what, met);
      const own = await workAt(card, await upTo(card));
      if (own.files.length === 0) return { all, work: await workAt(met, all), after: met };
      const out = (await lines(top, own, met)) === false;
      return { all, work: out ? own : await workAt(met, own.files), after: met, out };
    }
    const all = new Set(await upTo(main));
    const names = ["log", "--no-merges", "--no-renames", "--name-only", "-z", "--format=%x01%H", `${main}..${tip}`];
    const commits = (await must(top, names)).split("\x01").map((c) => c.split("\0").map((f) => f.trim()));
    const both = [...new Set(commits.flatMap(([, ...files]) => files.filter((f) => all.has(f))))];
    // The newest with work in it: a merge of `main`, or a commit of the card alone, after that isn't the work.
    const work = commits.find(([, ...files]) => files.some((f) => all.has(f)))?.[0] ?? tip;
    const files = both.length > 0 ? both : [...all];
    return { all: files, work: { before, without: await baseOf(top, work, before), work, files }, after: merge };
  }

  /**
   * Whether `main` took the feature out once it had it: the newest of its later commits that is clear says so. Changes of
   * the same files that don't tell, as when only some of its lines are gone, say nothing of it.
   */
  async function wasOut(top: string, { main }: Brought, { work, after, out = false }: Had): Promise<boolean> {
    const mine = new Set(work.files);
    const later = (await steps(top, after, main)).filter((s) => s.files.some((f) => mine.has(f)));
    for (const { id } of later.slice(0, looks)) {
      const there = await lines(top, work, id);
      if (there !== null) return !there;
    }
    return out;
  }

  /** The commits that `main` got with the feature: up to the last one of its card. */
  const cameWith = async (top: string, what: Brought): Promise<Set<string>> =>
    new Set(await lineOf(top, what.merge, await lastCard(top, what, what.main)));

  /** Whether a commit of `main` that says it reverts another took out what the feature brought to one of its `files`. */
  async function tookOut(top: string, what: Brought, files: string[]): Promise<boolean> {
    const { merge, main } = what;
    const named = ["log", "--extended-regexp", `--max-count=${looks}`, `--grep=${REVERTS}`, "--format=%H%n%B%x00"];
    const reverted = new Set<string>();
    const later = [main];
    // The newest first: a revert that was itself reverted takes nothing out.
    for (const commit of (await must(top, [...named, `${merge}..${main}`])).split("\0").map((c) => c.trim())) {
      const [id = "", ...body] = commit.split("\n");
      if (id === "" || reverted.has(id)) continue;
      const names = revertedIn(body.join("\n"));
      for (const was of names) reverted.add(was);
      const came = names.length > 0 ? await cameWith(top, what) : new Set<string>();
      // One that the feature made itself is part of it.
      const own = !came.has(id) && names.some((was) => came.has(was));
      const differ = new Set(await changed(top, `${merge}^1`, id));
      let out = (await changed(top, `${id}^1`, id)).some((f) => files.includes(f) && (own || !differ.has(f)));
      for (const at of later) out &&= (await has(top, id, `${id}^1`, at)) !== true;
      if (out) return true;
      later.push(id);
    }
    return false;
  }

  return (top: string, what: Brought): Promise<boolean> =>
    doubts([what.merge, what.to, what.tip, what.main].join(" "), async () => {
      const had = await filesOf(top, what);
      return (await wasOut(top, what, had)) || tookOut(top, what, had.all);
    });
}
