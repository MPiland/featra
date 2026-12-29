/**
 * Bringing back a feature that its base reverted after the merge (BUG-124, ADR 0037), on the user's Create PR. A new PR
 * of the branch as it is would bring only what came after the merge, as the base has the rest in its history. So one
 * commit on the branch first joins the base as GitHub has it with the whole feature put back; the branch is never
 * rewritten. Card files are the base's but for the feature's own and its stories', so it takes back no other card. When
 * the branch or the base on GitHub moves meanwhile, nothing changes, and why is thrown. When files conflict, the branch
 * doesn't change either: the same commit is kept at a ref of its own, with git's conflict marks in those files. The Dev
 * Lead merges that into the branch and resolves them, so the branch never has the revert without the work, and the next
 * click goes on from there.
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
import { failed } from "./git-run.ts";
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
  reverts: Pick<FeatureReverts, "onGithub" | "rejoin">;
  prs: Pick<FeaturePrs, "readNow" | "mergedAs" | "sentAgain">;
  facts: Pick<ReturnType<typeof createFeatureFacts>, "landing" | "reverted" | "tellOnce">;
}

/** What names each file that conflicted in the message of the commit made for the Dev Lead. */
const CONFLICT_TRAILER = "Conflict-in: ";
/** Where that commit of feature `id` is, as `git merge` takes it. */
export const backRef = (id: string) => `featra/back/${id}`;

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

  /** The files that conflicted in the commit `made` and that nobody resolved yet in `look`'s branch. */
  async function unresolved({ top, tip }: FeatureLook, made: string): Promise<string[]> {
    const message = (await git.must(top, ["show", "-s", "--format=%B", made])).stdout.split(/\r?\n/);
    const files = message.flatMap((l) => (l.startsWith(CONFLICT_TRAILER) ? l.slice(CONFLICT_TRAILER.length) : []));
    if (files.length === 0 || made === tip) return files;
    const marked = await git.git(top, ["--literal-pathspecs", "grep", "-lz", "-e", "^<<<<<<< ", tip, "--", ...files]);
    if (marked.code > 1) throw failed("git grep", marked);
    return marked.stdout.split("\0").flatMap((at) => (at === "" ? [] : at.slice(tip.length + 1)));
  }

  /** `bringBack` with the branch and the base read fresh, in the lane. */
  async function joinBase(dir: string, id: string): Promise<string> {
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
    const gone = await reverts.onGithub(look, prs.mergedAs(dir, look), main);
    if (!gone) throw new ApiError(m.revertedHere(base));
    const conflicting = (files: string[]) => new ApiError(m.bringBackConflicts(base, namedFiles(files)));
    // An earlier click made the commit: then the PR couldn't open, or the Dev Lead resolved what conflicted.
    const search = ["rev-list", "-1", `--grep=^${REVERTED_TRAILER}${gone.merge}`, `${main}..${tip}`];
    const made = (await git.must(top, search)).stdout.trim();
    if (made !== "") {
      const left = await unresolved(look, made);
      if (left.length > 0) throw conflicting(left);
      return made;
    }
    if (root && (await git.uncommitted(root, "")).length > 0) throw new ApiError(m.bringBackBusy(branch));

    const { tree, conflicts } = await reverts.rejoin(look, gone, main);
    const { path = look.path, drop, blobs } = await cardChanges(look, main, tree);
    const card = withBroughtBack((await cardOn(git, top, branch, path)) ?? look.card, gone.merge, toIso(now()));
    const trailers = [`${REVERTED_TRAILER}${gone.merge}`, ...conflicts.map((file) => `${CONFLICT_TRAILER}${file}`)];
    const commit = await commitWithCard(git.must, top, {
      tree,
      parents: (await git.isAncestor(top, main, tip)) ? [tip] : [tip, main],
      path,
      text: serializeCard(card),
      message: `${id}: brought back after ${base} reverted it\n\n${trailers.join("\n")}`,
      drop,
      blobs,
    });
    if (conflicts.length > 0) {
      const kept = await git.move(top, ["update-ref", `refs/${backRef(id)}`, commit]);
      if (kept.code !== 0) throw failed("git update-ref", kept);
      const summary = bringBackNotice(namedFiles(conflicts), backRef(id));
      facts.tellOnce(dir, look, { outcome: "behind main", summary }, `${summary}\0${gone.merge}`);
      throw conflicting(conflicts);
    }
    let moved = branch;
    const still = async () => {
      if ((await git.remoteTip(top, remote.name, base)) !== main) moved = base;
      return moved === branch && (await git.remoteTip(top, remote.name, branch)) === there;
    };
    if (!(await git.publish(top, branch, commit, tip, still))) throw new ApiError(m.bringBackMoved(moved));
    return commit;
  }

  return {
    /** Feature `look`'s new PR is on its card, with the work `commit` brought back. */
    async sent(dir: string, look: FeatureLook, commit: string): Promise<void> {
      await prs.sentAgain(dir, look, commit);
      // Only for the Dev Lead, and only until now; one that stays is replaced by the next.
      await git.move(look.top, ["update-ref", "-d", `refs/${backRef(look.card.id)}`]);
    },

    /** Whether feature `look`'s base reverted it, with its PR read fresh. */
    async needed(dir: string, look: FeatureLook): Promise<boolean> {
      const { id, pr } = look.card;
      const found = pr ? await prs.readNow(dir, id, pr) : null;
      const at = found ? await facts.landing(dir, look, found) : null;
      return at?.pr === "reverted" || (await facts.reverted(dir, look, true)) !== null;
    },

    /**
     * Puts the commit that brings feature `id` back on its branch here, unless an earlier click or the Dev Lead did;
     * that commit. Throws why it can't, with the branch as it was. Nothing is pushed.
     */
    bringBack: (dir: string, id: string): Promise<string> => lane.exclusive(() => joinBase(dir, id)),
  };
}
