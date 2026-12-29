/**
 * A feature that its base has, or had, and reverted since (BUG-124, ADR 0037): merged on GitHub or by hand, and not
 * Done yet. Once found, the reverted merge is remembered outside the branch (revert-records.ts), and the feature counts
 * as reverted until its base has all of its work again, or its branch has the commit of Create PR that brought the work
 * back. The base is looked at as it is here and as GitHub has it: reverted in either, it is reverted. The one judge of
 * the scan, the reads and Create PR.
 */
import { CANCELLED, errorMessage, parseCard } from "@featra/work-format";
import { lastWork, type Landing } from "./feature-landing.ts";
import type { FeatureLook } from "./feature-look.ts";
import type { MergeGit } from "./merge-git.ts";
import { cardOn } from "./merge-settle.ts";
import { createRevertJudge, type Joined, type Landed, type Reverted } from "./revert-judge.ts";
import { createRevertRecords, type RevertRecord } from "./revert-records.ts";
import type { Scan } from "./work-scan.ts";

/** What GitHub says of the feature's PR once it is merged into its base. */
export type MergedInto = Pick<Landed, "head" | "merge">;

/** The feature asked about, in the repository whose git directory is `common`: its branch, at `tip`. */
export interface AskedFeature {
  common: string;
  top: string;
  id: string;
  branch: string;
  tip: string;
}

const askedOf = ({ scan, card, top, branch, tip }: FeatureLook): AskedFeature => ({
  common: scan.collected.git.paths.common,
  top,
  id: card.id,
  branch,
  tip,
});

export function createFeatureReverts(git: MergeGit, log: (message: string) => void = () => {}) {
  const judge = createRevertJudge(git.git, log);
  const records = createRevertRecords(log);

  const recordOf = ({ common, id, branch }: AskedFeature): Promise<RevertRecord | null> =>
    records.get(common, id, branch).catch((err: unknown) => {
      log(`What was reverted of ${id} couldn't be read: ${errorMessage(err)}`);
      return null;
    });

  /** Changes what is remembered of feature `id`; a file that can't be read is logged. */
  const change = ({ common, id }: Pick<AskedFeature, "common" | "id">, to: Parameters<typeof records.change>[2]) =>
    records
      .change(common, id, to)
      .catch((err: unknown) => log(`What was reverted of ${id} is kept: ${errorMessage(err)}`));

  /** The commits feature `look`'s base is at: here, and on `remote`, unless one has the other in its history. */
  async function basesOf({ top, base }: FeatureLook, remote: string | null, fetch = false): Promise<string[]> {
    const here = await git.commitOf(top, `refs/heads/${base}`);
    const fetched = remote && fetch ? await git.fetchTip(top, remote, base) : null;
    const there = fetched ?? (remote ? await git.commitOf(top, `refs/remotes/${remote}/${base}`) : null);
    if (!here || !there || here === there) return [here ?? there].filter((tip) => tip !== null);
    if (await git.isAncestor(top, here, there)) return [there];
    return (await git.isAncestor(top, there, here)) ? [here] : [here, there];
  }

  /** How one of `mains` stands without the work that `record` says was reverted; null when each that got it has it. */
  async function stands({ top, tip }: AskedFeature, record: RevertRecord, mains: string[]): Promise<Reverted | null> {
    const { merge, head, seems } = record;
    const got = [];
    for (const main of mains) if (await git.isAncestor(top, merge, main)) got.push(main);
    for (const main of got.length ? got : mains) {
      const has = await judge.has(top, record, tip, main);
      if (has !== true) return { merge, head, seems: seems && has === null };
    }
    return null;
  }

  /** How one of `mains` reverted feature `at`: as `record` has it, else what was `landed` of it. Writes nothing. */
  async function ask(
    at: AskedFeature,
    record: RevertRecord | null,
    landed: () => Landed | Promise<Landed>,
    mains: string[],
  ): Promise<Reverted | null> {
    if (record && !(record.back && (await git.isAncestor(at.top, record.back, at.tip))))
      return stands(at, record, mains);
    const work = await landed();
    for (const main of mains) {
      const found = await judge.of(at.top, work, main);
      if (found) return found;
    }
    return null;
  }

  /** What was merged of feature `look`: its PR's commits, `pr`, else its branch's own work. */
  const landedOf = (look: FeatureLook, pr: MergedInto | null) => async (): Promise<Landed> => ({
    ...(pr ?? { head: await lastWork(git, look) }),
    tip: look.tip,
  });

  /**
   * How feature `look`'s base reverted it, null when it didn't; with `fetch`, `remote`'s base is fetched first. Never of
   * a Done one. What it finds is remembered, until every base has the work.
   */
  async function of(look: FeatureLook, remote: string | null, pr: MergedInto | null, fetch = false) {
    const at = askedOf(look);
    const bases = await basesOf(look, remote, fetch);
    const record = await recordOf(at);
    const found = await ask(at, record, landedOf(look, pr), bases);
    if (found && (await cardOn(git, look.top, look.base, look.path))?.status === "done") return null;
    // One that Create PR brought back is found again only as a new revert: a read from before that says nothing new.
    const again = record?.merge === found?.merge;
    if ((record?.back && again) || (!found && (record?.back || bases.length === 0))) return found;
    const told = again && record?.told ? { told: true as const } : {};
    const next = found && { branch: at.branch, merge: found.merge, head: found.head, seems: found.seems, ...told };
    // Changed since it was read above, as by Create PR: this answer is the old one, and the next read has the new.
    await change(at, (was) => (was === null || was === record ? next : was));
    return found;
  }

  /** Whether one of `mains` had a merge of the branch of feature `look`, by its card, which only its branch has active. */
  async function mergedBefore({ top, path }: FeatureLook, mains: string[]): Promise<boolean> {
    // First-parent diffs print a patch unless told not to.
    const changes = ["log", "-s", "--first-parent", "--diff-merges=first-parent", "--diff-filter=M", "--format=%H"];
    const out = (await git.must(top, [...changes, ...mains, "--", `:(top,literal)${path}`])).stdout;
    for (const commit of out.split(/\r?\n/).filter(Boolean)) {
      const { status } = parseCard((await git.must(top, ["show", `${commit}:${path}`])).stdout, path);
      if (status === "active" || status === "done") return true;
    }
    return false;
  }

  return {
    of,

    /** What was reverted of feature `look` last, whether or not it was brought back since. */
    recordOf: (look: FeatureLook) => recordOf(askedOf(look)),

    /** How `main` reverted feature `at`, for a scan: it only reads, and goes on without the answer when git fails. */
    here: async (at: AskedFeature, main: string): Promise<Reverted | null> =>
      ask(at, await recordOf(at), () => ({ head: at.tip, tip: at.tip }), [main]).catch((err: unknown) => {
        log(`Whether ${at.id} was reverted couldn't be read: ${errorMessage(err)}`);
        return null;
      }),

    /** How `main`, as GitHub has it now, reverted feature `look`, for Create PR. */
    onGithub: async (look: FeatureLook, pr: MergedInto | null, main: string): Promise<Reverted | null> =>
      ask(askedOf(look), await recordOf(askedOf(look)), landedOf(look, pr), [main]),

    /** The branch of feature `look` and `main` with the work that `gone` took out (revert-judge.ts). */
    rejoin: ({ top, tip }: FeatureLook, gone: Reverted, main: string): Promise<Joined> =>
      judge.rejoin(top, gone, tip, main),

    /**
     * Whether feature `look`, with no PR, was sent to its base before: reverted, as far as is remembered, or by the
     * base's history. Then only the user's click sends it again; also while git can't tell.
     */
    async sentBefore(look: FeatureLook, remote: string | null): Promise<boolean> {
      try {
        const { common, id, branch } = askedOf(look);
        if (await records.get(common, id, branch)) return true;
        return await mergedBefore(look, await basesOf(look, remote));
      } catch (err) {
        log(`Whether ${look.card.id} was merged before couldn't be read: ${errorMessage(err)}`);
        return true;
      }
    },

    /** Has `tell` tell the Dev Lead of feature `look` that it was reverted, unless it was told of that merge. */
    async tellOnce(look: FeatureLook, tell: () => boolean): Promise<void> {
      await change(askedOf(look), (was) => (was && !was.told && tell() ? { ...was, told: true } : was));
    },

    /** Create PR sent feature `look` again, with the work brought back by `commit`: it waits no more. */
    async sent(look: FeatureLook, commit: string): Promise<void> {
      await change(askedOf(look), (was) => was && { ...was, back: commit });
    },

    /** Forgets what was reverted of the features of `scan` that are Done or Cancelled. */
    async prune({ resolution, collected }: Scan): Promise<void> {
      const { common } = collected.git.paths;
      for (const { card } of resolution.cards)
        if (card.type === "feature" && (card.status === "done" || card.status === CANCELLED))
          await change({ common, id: card.id }, () => null);
    },

    /** Where the merged PR of feature `look` stands, `at` by its merge alone, once its base's later commits are read. */
    async landing(look: FeatureLook, remote: string, pr: MergedInto | null, at: Landing): Promise<Landing> {
      if (at.pr !== "landed" && at.pr !== "merged") return at;
      const found = await of(look, remote, pr, true);
      return found ? { pr: "reverted", ...found } : at;
    },
  };
}

export type FeatureReverts = ReturnType<typeof createFeatureReverts>;
