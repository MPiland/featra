/**
 * A feature that its base has, or had, and reverted since (BUG-124): merged on GitHub or by hand, and not Done yet. The
 * base is looked at as it is here and as GitHub has it: reverted in either, it is reverted, so nothing settles the
 * feature between the two.
 */
import { lastWork, type Landing } from "./feature-landing.ts";
import type { FeatureLook } from "./feature-look.ts";
import type { MergeGit } from "./merge-git.ts";
import { cardOn } from "./merge-settle.ts";
import { createRevertJudge, type Landed, type Verdict } from "./revert-judge.ts";

/** What GitHub says of the feature's PR once it is merged into its base. */
export type MergedInto = Pick<Landed, "head" | "merge">;

export function createFeatureReverts(git: MergeGit, log?: (message: string) => void) {
  const judge = createRevertJudge(git.git, log);

  /** The commits feature `look`'s base is at: here, and on `remote`, unless one has the other in its history. */
  async function basesOf({ top, base }: FeatureLook, remote: string | null, fetch: boolean): Promise<string[]> {
    const here = await git.commitOf(top, `refs/heads/${base}`);
    const fetched = remote && fetch ? await git.fetchTip(top, remote, base) : null;
    const there = fetched ?? (remote ? await git.commitOf(top, `refs/remotes/${remote}/${base}`) : null);
    if (!here || !there || here === there) return [here ?? there].filter((tip) => tip !== null);
    if (await git.isAncestor(top, here, there)) return [there];
    return (await git.isAncestor(top, there, here)) ? [here] : [here, there];
  }

  /** What was merged of feature `look`: its PR's commits, `pr`, else its branch's own work. */
  const landedOf = async (look: FeatureLook, pr: MergedInto | null): Promise<Landed> => ({
    ...(pr ?? { head: await lastWork(git, look), card: look.path }),
    tip: look.tip,
  });

  /** Whether feature `look`'s base reverted it; with `fetch`, `remote`'s base is fetched first. Never of a Done one. */
  async function of(look: FeatureLook, remote: string | null, pr: MergedInto | null, fetch = false): Promise<Verdict> {
    const landed = await landedOf(look, pr);
    let verdict: Verdict = "kept";
    for (const base of await basesOf(look, remote, fetch)) {
      const found = await judge.of(look.top, landed, base);
      if (typeof found === "object")
        return (await cardOn(git, look.top, look.base, look.path))?.status === "done" ? "kept" : found;
      if (found === "back") verdict = found;
    }
    return verdict;
  }

  return {
    of,
    judge,
    landedOf,

    /** Where the merged PR of feature `look` stands, `at` by its merge alone, once its base's later commits are read. */
    async landing(look: FeatureLook, remote: string, pr: MergedInto | null, at: Landing): Promise<Landing> {
      if (at.pr !== "landed" && at.pr !== "merged") return at;
      const verdict = await of(look, remote, pr, true);
      if (verdict === "kept") return at;
      return verdict === "back" ? { pr: "landed", also: look.tip } : { pr: "reverted", ...verdict };
    },
  };
}

export type FeatureReverts = ReturnType<typeof createFeatureReverts>;
