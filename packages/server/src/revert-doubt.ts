/**
 * Whether a base may have reverted a feature although nothing tells what it had of it (BUG-124, ADR 0037): it got the
 * feature by moving up to the branch, or by a rebase. Two things say so. All of the feature's files are as they were
 * before: one alone can be a file the feature tried and dropped, or one deleted since. Or a commit that says it reverts
 * another took out what never came back: it put a file back as it was before, or names a commit that came with the feature.
 */
import { revertedIn } from "./feature-undone.ts";
import { remembering } from "./remembering.ts";

/** What the judge has for it (revert-judge.ts). */
export interface DoubtDeps {
  must: (top: string, args: string[]) => Promise<string>;
  /** The files outside the cards that differ between two commits. */
  changed: (top: string, from: string, to: string) => Promise<string[]>;
  /** The files outside the cards that `main`'s own commits since `from` changed. */
  since: (top: string, from: string, main: string) => Promise<string[]>;
  /** Whether `at` has what changed from `without` to `work`; null in between. */
  has: (top: string, without: string, work: string, at: string) => Promise<boolean | null>;
  /** How many commits that say they revert something are looked at. */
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

/** How a line starts that git or GitHub writes in a commit that reverts another. */
const REVERTS = '^(This reverts commit [0-9a-f]|Reverts .*#[0-9]|Revert ")';

const known = (all: string[], surely: string[] = []) => ({ all, surely: surely.length > 0 ? surely : all });

export function createRevertDoubt({ must, changed, since, has, looks }: DoubtDeps) {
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
   * The feature's files, as far as is known: `all`, and those that are `surely` its own. When `main` was moved up to the
   * branch they came up to the last commit on the line of both, whatever either got since. Up to the card's last commit
   * there they are surely its own: the branch may have been moved up to `main` later. After a rebase they are those that
   * the branch changed too, or else all that `main` changed since.
   */
  async function filesOf(top: string, what: Brought): Promise<{ all: string[]; surely: string[] }> {
    const { merge, to, tip, main } = what;
    const upTo = (at: string) => since(top, `${merge}^1`, at);
    if (to !== null) return known(await upTo(to));
    const branch = new Set(await lineOf(top, merge, tip));
    const met = branch.has(merge) ? (await lineOf(top, merge, main)).find((c) => branch.has(c)) : undefined;
    if (met !== undefined) return known(await upTo(met), await upTo(await lastCard(top, what, met)));
    const all = new Set(await upTo(main));
    const own = ["log", "--no-merges", "--no-renames", "--name-only", "-z", "--format=", `${main}..${tip}`];
    const both = (await must(top, own)).split("\0").flatMap((f) => (all.has(f.trimStart()) ? f.trimStart() : []));
    return known(both.length > 0 ? both : [...all]);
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
      const { all, surely } = await filesOf(top, what);
      const differ = new Set(await changed(top, `${what.merge}^1`, what.main));
      return (surely.length > 0 && !surely.some((f) => differ.has(f))) || tookOut(top, what, all);
    });
}
