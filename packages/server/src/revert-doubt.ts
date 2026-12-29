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

export function createRevertDoubt({ must, changed, since, has, looks }: DoubtDeps) {
  const doubts = remembering<boolean>();

  /**
   * The feature's files, as far as is known: those that came with it, or that its branch changed too, or else all that
   * `main` changed since.
   */
  async function filesOf(top: string, { merge, to, tip, main }: Brought): Promise<string[]> {
    if (to !== null) return since(top, `${merge}^1`, to);
    const all = new Set(await since(top, `${merge}^1`, main));
    const own = ["log", "--no-merges", "--no-renames", "--name-only", "-z", "--format=", `${main}..${tip}`];
    const both = (await must(top, own)).split("\0").flatMap((f) => (all.has(f.trimStart()) ? f.trimStart() : []));
    return both.length > 0 ? both : [...all];
  }

  /**
   * The commits that `main` got with the feature: up to the last one of its card, which is the feature's own while it is
   * in progress. A revert can put the card back too, and says nothing here.
   */
  async function cameWith(top: string, { merge, main, path }: Brought): Promise<Set<string>> {
    const own = ["--first-parent", "--extended-regexp", "--invert-grep", `--grep=${REVERTS}`];
    const card = ["rev-list", "-1", ...own, `${merge}^1..${main}`, "--", `:(top,literal)${path}`];
    const last = (await must(top, card)) || merge;
    return new Set((await must(top, ["rev-list", "--first-parent", `${merge}^1..${last}`])).split(/\r?\n/));
  }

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
      const [files, differ] = [await filesOf(top, what), new Set(await changed(top, `${what.merge}^1`, what.main))];
      return (files.length > 0 && !files.some((f) => differ.has(f))) || tookOut(top, what, files);
    });
}
