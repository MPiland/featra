/**
 * A feature that its base has, or had, and reverted since (BUG-124, ADR 0037): merged on GitHub or by hand, and not
 * Done yet. Once found, the reverted merge is remembered outside the branch (revert-records.ts), and the feature counts
 * as reverted until its base has all of its work again, or its branch has the commit of Create PR that brought the work
 * back. The base is looked at as it is here and as GitHub has it: reverted in either, it is reverted. With nothing
 * remembered, as after a revert that got into the branch before Featra saw it, the base's history of the feature's card
 * tells what it had. The one judge of the scan, the reads and Create PR.
 */
import { CANCELLED, errorMessage, parseCard } from "@featra/work-format";
import { lastWork, REVERTED_TRAILER, type Landing } from "./feature-landing.ts";
import type { FeatureLook } from "./feature-look.ts";
import { undone } from "./feature-undone.ts";
import type { MergeGit } from "./merge-git.ts";
import { cardOn } from "./merge-settle.ts";
import { createRevertJudge, type Joined, type Landed, type Reverted } from "./revert-judge.ts";
import { remembering } from "./remembering.ts";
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
  /** Its card file. */
  path: string;
}

/** Where a commit is kept for the Dev Lead of feature `id`, as `git merge` takes it (feature-rejoin.ts). */
export const backRef = (id: string) => `featra/back/${id}`;

const askedOf = ({ scan, card, top, branch, tip, path }: FeatureLook): AskedFeature => ({
  common: scan.collected.git.paths.common,
  top,
  id: card.id,
  branch,
  tip,
  path,
});

export function createFeatureReverts(git: MergeGit, log: (message: string) => void = () => {}) {
  const judge = createRevertJudge(git.git, log);
  const records = createRevertRecords(log);
  const came = remembering<Reverted | null>();
  const tookBack = remembering<boolean>();

  /**
   * Changes what is remembered of feature `id`, in the repository at `top`; a file that can't be read is logged. With
   * nothing left to bring back, the commit kept for its Dev Lead goes too.
   */
  async function change(
    { common, top, id }: Pick<AskedFeature, "common" | "top" | "id">,
    to: Parameters<typeof records.change>[2],
  ): Promise<void> {
    try {
      if (await records.change(common, id, to)) await git.move(top, ["update-ref", "-d", `refs/${backRef(id)}`]);
    } catch (err) {
      log(`What was reverted of ${id} is kept: ${errorMessage(err)}`);
    }
  }

  /** What is remembered of feature `at`; one with a commit that git doesn't know is dropped, and logged. */
  async function recordOf(at: AskedFeature): Promise<RevertRecord | null> {
    const { common, top, id, branch } = at;
    const record = await records.get(common, id, branch).catch((err: unknown) => {
      log(`What was reverted of ${id} couldn't be read: ${errorMessage(err)}`);
      return null;
    });
    for (const commit of record ? [record.merge, record.head, record.back ?? record.head] : []) {
      const known = await git.git(top, ["rev-parse", "--verify", "--quiet", `${commit}^{commit}`]);
      // Any other failure is git's own, as while it is busy.
      if (known.code !== 1) continue;
      log(`What was reverted of ${id} is forgotten: git doesn't know ${commit}.`);
      await change(at, (was) => (was === record ? null : was));
      return null;
    }
    return record;
  }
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
    const got = [];
    for (const main of mains) if (await git.isAncestor(top, record.merge, main)) got.push(main);
    for (const main of got.length ? got : mains) {
      const found = await judge.still(top, record, tip, main);
      if (found) return found;
    }
    return null;
  }

  /** Whether the card at `path` is active or Done in `commit`: until the feature is merged, only its branch has it so. */
  async function started(top: string, commit: string, path: string): Promise<boolean> {
    const shown = await git.git(top, ["show", `${commit}:${path}`]);
    const status = shown.code === 0 ? parseCard(shown.stdout, path).status : null;
    return status === "active" || status === "done";
  }

  /**
   * The last commit of `main` that brought it feature `at`, by the card: its merge, with the branch's commit in it, or
   * its squash, which is all of it. Of any other, as the first of a rebase, what else came is `unsure`. Null when `main`
   * never had it.
   */
  const cameIn = ({ top, path }: Pick<AskedFeature, "top" | "path">, main: string) =>
    came(`${main} ${path}`, async (): Promise<Reverted | null> => {
      // First-parent diffs print a patch unless told not to.
      const changes = ["log", "-s", "--first-parent", "--diff-merges=first-parent", "--diff-filter=M"];
      const out = (await git.must(top, [...changes, "--format=%H %P", main, "--", `:(top,literal)${path}`])).stdout;
      let edit: Reverted | null = null;
      for (const line of out.split(/\r?\n/).filter(Boolean)) {
        const [merge = "", parent = "", head] = line.split(" ");
        if (!(await started(top, merge, path))) continue;
        if (head !== undefined) return { merge, head, seems: true };
        const brings = await judge.brings(top, merge);
        const one: Reverted = { merge, head: merge, seems: true };
        if (!(await started(top, parent, path))) return brings ? one : { ...one, unsure: true };
        if (brings) edit ??= { ...one, unsure: true };
      }
      return edit;
    });

  /** How one of `mains` reverted feature `at`, by what its history says it had. `sent`: the card has a PR. */
  async function forgotten({ top, tip, path }: AskedFeature, mains: string[], sent: boolean): Promise<Reverted | null> {
    for (const main of mains) {
      const had = await cameIn({ top, path }, main);
      if (!had) continue;
      // Create PR brought it back, and its new PR is on the card.
      const back = ["rev-list", "-1", `--grep=^${REVERTED_TRAILER}${had.merge}`, `${main}..${tip}`];
      if (sent && (await git.must(top, back)).stdout.trim() !== "") continue;
      // Merged by moving the base up to the branch.
      const whole = had.unsure && (await git.isAncestor(top, tip, main)) && (await started(top, tip, path));
      const found = await judge.lost(top, had, { tip, to: whole ? tip : null, main, path });
      if (found) return found;
    }
    return null;
  }
  /**
   * How one of `mains` reverted feature `at`: as `record` has it, else what was `landed` of it, else what its history
   * says. Writes nothing. `sent`: its card has a PR.
   */
  async function ask(
    at: AskedFeature,
    record: RevertRecord | null,
    landed: () => Landed | Promise<Landed>,
    mains: string[],
    sent: boolean,
  ): Promise<Reverted | null> {
    const { top, tip } = at;
    const back = record?.back && (await git.isAncestor(top, record.back, tip)) ? record.back : null;
    if (record && back === null) return stands(at, record, mains);
    if (
      record &&
      back !== null &&
      (await tookBack([back, tip, ...mains].join(" "), () => undone(git, at, back, mains)))
    ) {
      const found = await stands(at, record, mains);
      const merged = await Promise.all(mains.map((main) => git.isAncestor(top, back, main)));
      return found && { ...found, ...(merged.includes(true) ? {} : { undone: true as const }) };
    }
    const work = await landed();
    for (const main of mains) {
      const found = await judge.of(at.top, work, main);
      if (found) return found;
    }
    // GitHub says which merge it is, or the record had an earlier one that is back: there is no other to look for.
    return work.merge || back !== null ? null : forgotten(at, mains, sent);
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
    const found = await ask(at, record, landedOf(look, pr), bases, look.card.pr !== null);
    if (found && (await cardOn(git, look.top, look.base, look.path))?.status === "done") return null;
    // One that Create PR brought back is found again only as a new revert: a read from before that says nothing new.
    if (found?.unsure) return found;
    const again = record?.merge === found?.merge;
    if ((record?.back && again) || (!found && (record?.back || bases.length === 0))) return found;
    const told = again && record?.told ? { told: true as const } : {};
    const next = found && { branch: at.branch, merge: found.merge, head: found.head, seems: found.seems, ...told };
    // Changed since it was read above, as by Create PR: this answer is the old one, and the next read has the new.
    await change(at, (was) => (was === null || was === record ? next : was));
    return found;
  }

  return {
    of,

    /** How `main` reverted feature `at`, for a scan: it only reads, and goes on without the answer when git fails. */
    here: async (at: AskedFeature, main: string): Promise<Reverted | null> =>
      ask(at, await recordOf(at), () => ({ head: at.tip, tip: at.tip }), [main], false).catch((err: unknown) => {
        log(`Whether ${at.id} was reverted couldn't be read: ${errorMessage(err)}`);
        return null;
      }),

    /** How `main`, as GitHub has it now, reverted feature `look`, for Create PR. */
    onGithub: async (look: FeatureLook, pr: MergedInto | null, main: string): Promise<Reverted | null> =>
      ask(askedOf(look), await recordOf(askedOf(look)), landedOf(look, pr), [main], look.card.pr !== null),

    /** The branch of feature `look` and `main` with the work that `gone` took out (revert-judge.ts). */
    rejoin: ({ top, tip }: FeatureLook, gone: Reverted, main: string): Promise<Joined> =>
      judge.rejoin(top, gone, tip, main),

    /**
     * Whether feature `look`, with no PR, was sent to its base before: reverted, as far as is remembered, or by the
     * base's history. Then only the user's click sends it again; also while git can't tell.
     */
    async sentBefore(look: FeatureLook, remote: string | null): Promise<boolean> {
      try {
        const at = askedOf(look);
        if (await records.get(at.common, at.id, at.branch)) return true;
        for (const main of await basesOf(look, remote)) if (await cameIn(at, main)) return true;
        return false;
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
      const { common, top } = collected.git.paths;
      for (const { card } of resolution.cards)
        if (card.type === "feature" && (card.status === "done" || card.status === CANCELLED))
          await change({ common, top, id: card.id }, () => null);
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
