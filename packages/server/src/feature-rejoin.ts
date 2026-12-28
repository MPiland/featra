/**
 * Bringing back a feature that its base reverted after the merge (BUG-124, ADR 0037), on the user's Create PR. A new PR
 * of the branch as it is would bring only what came after the merge, as the base has the rest in its history. So one
 * commit on the branch first joins the base as GitHub has it with the whole feature put back; the branch is never
 * rewritten. Card files are the base's but for the feature's own and its stories', so it takes back no other card. When
 * the branch or the base on GitHub moves meanwhile, or files conflict, nothing changes, and why is thrown.
 */
import {
  bringBackNotice,
  CARDS_DIR,
  FEATURE_END_MESSAGES,
  idFromFileName,
  namedFiles,
  serializeCard,
  toIso,
  withBroughtBack,
} from "@featra/work-format";
import { ApiError } from "./api-error.ts";
import { commitWithCard } from "./card-commit.ts";
import type { CardLane } from "./card-lane.ts";
import type { createFeatureFacts } from "./feature-facts.ts";
import { REVERTED_TRAILER } from "./feature-landing.ts";
import { needLanded, type FeatureLook } from "./feature-look.ts";
import type { FeaturePrs } from "./feature-pr.ts";
import type { FeatureReverts } from "./feature-reverted.ts";
import { githubRemote } from "./github-detect.ts";
import type { MergeGit } from "./merge-git.ts";
import { githubNeeded } from "./merge-route.ts";
import { cardOn } from "./merge-settle.ts";
import type { Scan } from "./work-scan.ts";

export interface FeatureRejoinDeps {
  /** The scan an action decides on, which throws why the project can't be read. */
  read: (dir: string) => Promise<Scan | null>;
  git: MergeGit;
  gitCommand?: string | undefined;
  lane: CardLane;
  now: () => Date;
  reverts: FeatureReverts;
  prs: Pick<FeaturePrs, "readNow" | "mergedAs">;
  facts: Pick<ReturnType<typeof createFeatureFacts>, "landing" | "reverted" | "tellOnce">;
}

/** The id of the card whose file is at `path`. */
const idOf = (path: string) => idFromFileName(path.slice(CARDS_DIR.length + 1)) ?? "";

export function createFeatureRejoin(deps: FeatureRejoinDeps) {
  const { read, git, lane, now, reverts, prs, facts } = deps;
  const m = FEATURE_END_MESSAGES;

  /** The card files of `tree`, by path. */
  async function cardsIn(top: string, tree: string): Promise<Map<string, string>> {
    const listed = (await git.must(top, ["ls-tree", "-r", "-z", tree, "--", `${CARDS_DIR}/`])).stdout;
    const entries = listed.split("\0").flatMap((line) => {
      const [, sha, path] = /^\d+ blob ([0-9a-f]+)\t(.+\.md)$/s.exec(line) ?? [];
      return sha && path ? [[path, sha] as const] : [];
    });
    return new Map(entries);
  }

  /** What turns the card files of `tree` into the base's, but for those of feature `look` and its stories. */
  async function cardChanges({ top, tip, card, scan }: FeatureLook, main: string, tree: string) {
    const own = new Set([
      card.id,
      ...scan.resolution.cards.flatMap((c) => (c.card.parent === card.id ? c.card.id : [])),
    ]);
    const [merged, theirs, ours] = [await cardsIn(top, tree), await cardsIn(top, main), await cardsIn(top, tip)];
    const mine = [...ours].filter(([path]) => own.has(idOf(path)));
    const has = new Set(mine.map(([path]) => idOf(path)));
    const wanted = new Map([...[...theirs].filter(([path]) => !has.has(idOf(path))), ...mine]);
    return {
      path: mine.find(([path]) => idOf(path) === card.id)?.[0],
      drop: [...merged.keys()].filter((path) => !wanted.has(path)),
      blobs: [...wanted].flatMap(([path, blob]) => (merged.get(path) === blob ? [] : { path, blob })),
    };
  }

  /** `bringBack` with the branch and the base read fresh, in the lane. */
  async function joinBase(dir: string, id: string): Promise<void> {
    const look = await needLanded(git, await read(dir), id);
    const { top, tip, base, branch, root } = look;
    const remote = await githubRemote(dir, deps.gitCommand);
    const main = remote && (await git.fetchTip(top, remote.name, base));
    const there = remote ? await git.remoteTip(top, remote.name, branch) : undefined;
    if (!remote || !main || there === undefined) throw githubNeeded("unchecked");
    if (there !== null && there !== tip) {
      const fetched = await git.fetchTip(top, remote.name, branch);
      if (!fetched || !(await git.isAncestor(top, fetched, tip))) throw new ApiError(m.remoteAhead(branch));
    }
    // An earlier click made the commit, and then the PR couldn't open.
    const made = ["rev-list", "-1", `--grep=^${REVERTED_TRAILER}`, `${main}..${tip}`];
    if ((await git.must(top, made)).stdout.trim() !== "") return;
    const verdict = await reverts.judge.of(top, await reverts.landedOf(look, prs.mergedAs(dir, look)), main);
    if (typeof verdict !== "object") throw new ApiError(m.revertedHere(base));
    if (root && (await git.uncommitted(root, "")).length > 0) throw new ApiError(m.bringBackBusy(branch));

    const { tree, conflicts } = await reverts.judge.rejoin(top, { ...verdict, tip }, main);
    if (conflicts.length > 0) {
      const files = namedFiles(conflicts);
      facts.tellOnce(dir, look, { outcome: "behind main", summary: bringBackNotice(base, verdict.merge, files) });
      throw new ApiError(m.bringBackConflicts(base, files));
    }
    const { path = look.path, drop, blobs } = await cardChanges(look, main, tree);
    const card = withBroughtBack((await cardOn(git, top, branch, path)) ?? look.card, verdict.merge, toIso(now()));
    const commit = await commitWithCard(git.must, top, {
      tree,
      parents: (await git.isAncestor(top, main, tip)) ? [tip] : [tip, main],
      path,
      text: serializeCard(card),
      message: `${id}: brought back after ${base} reverted it\n\n${REVERTED_TRAILER}${verdict.merge}`,
      drop,
      blobs,
    });
    let moved = branch;
    const still = async () => {
      if ((await git.remoteTip(top, remote.name, base)) !== main) moved = base;
      return moved === branch && (await git.remoteTip(top, remote.name, branch)) === there;
    };
    if (!(await git.publish(top, branch, commit, tip, still))) throw new ApiError(m.bringBackMoved(moved));
  }

  return {
    /** Whether feature `look`'s base reverted it, with its PR read fresh. */
    async needed(dir: string, look: FeatureLook): Promise<boolean> {
      const { id, pr } = look.card;
      const found = pr ? await prs.readNow(dir, id, pr) : null;
      const at = found ? await facts.landing(dir, look, found) : null;
      return at?.pr === "reverted" || (await facts.reverted(dir, look, true)) !== null;
    },

    /**
     * Puts the commit that brings feature `id` back on its branch here, unless an earlier click did; throws why it
     * can't, with nothing changed. Nothing is pushed.
     */
    bringBack: (dir: string, id: string): Promise<void> => lane.exclusive(() => joinBase(dir, id)),
  };
}
