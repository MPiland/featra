/**
 * Bringing back a feature that its base reverted after the merge (BUG-124, ADR 0037), on the user's Create PR. A new PR
 * of the branch as it is would bring only what came after the merge, as the base has the rest in its history. So one
 * commit on the branch first joins the base as GitHub has it with the whole feature put back; the branch is never
 * rewritten. Card files are the base's but for the feature's own and its stories', so it takes back no other card. When
 * the branch or the base on GitHub moves meanwhile, nothing changes, and why is thrown. When files conflict, the branch
 * doesn't change either: the same commit is kept at a ref of its own, with git's conflict marks in those files, or one
 * side's text where git puts none. The Dev Lead merges that into the branch and resolves them, so the branch never has
 * the revert without the work, and the next click goes on from there.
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
import { backRef, type FeatureReverts } from "./feature-reverted.ts";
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

/** What names each file that conflicted in the message of the commit made for the Dev Lead: with marks in it, or not. */
const CONFLICT_TRAILER = "Conflict-in: ";
const KEPT_TRAILER = "Kept-in: ";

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

  /** Whether `a` and `b` have the same at `path`, a file or none. */
  const same = async (top: string, a: string, b: string, path: string) =>
    (await git.must(top, ["--literal-pathspecs", "diff-tree", "-r", "--name-only", a, b, "--", path])).stdout === "";

  /** Which of `files` have git's conflict marks in `tree`. */
  async function marked(top: string, tree: string, files: string[]): Promise<string[]> {
    if (files.length === 0) return [];
    const found = await git.git(top, ["--literal-pathspecs", "grep", "-lz", "-e", "^<<<<<<< ", tree, "--", ...files]);
    if (found.code > 1) throw failed("git grep", found);
    return found.stdout.split("\0").flatMap((at) => (at === "" ? [] : at.slice(tree.length + 1)));
  }

  /**
   * The files that conflicted in the commit `made` and that nobody resolved yet in `look`'s branch: those with marks
   * still, and those kept without, until a later commit changes one or names it.
   */
  async function unresolved({ top, tip }: FeatureLook, made: string): Promise<string[]> {
    const message = (await git.must(top, ["show", "-s", "--format=%B", made])).stdout.split(/\r?\n/);
    const named = (trailer: string) =>
      message.flatMap((l) => (l.startsWith(trailer) ? l.slice(trailer.length).trimEnd() : []));
    const [conflicts, kept] = [named(CONFLICT_TRAILER), named(KEPT_TRAILER)];
    if (made === tip) return [...conflicts, ...kept];
    const left = await marked(top, tip, conflicts);
    const later = ["rev-list", "-1", "--ancestry-path", `${made}..${tip}`];
    for (const file of kept) {
      const says = await git.must(top, [...later, "--fixed-strings", `--grep=${file}`]);
      const changes = await git.must(top, ["--literal-pathspecs", ...later, "--", file]);
      if (`${says.stdout}${changes.stdout}`.trim() === "") left.push(file);
    }
    return left;
  }

  /** Whether `look`'s branch took out again what the commit `made` brought: by a revert of it, or file by file. */
  async function undone({ top, tip }: FeatureLook, made: string): Promise<boolean> {
    const log = (await git.must(top, ["log", "--format=%H %P%n%B%x00", `${made}..${tip}`])).stdout;
    const reverted = new Set<string>();
    // The newest first: a revert that was itself reverted takes nothing out.
    for (const commit of log.split("\0").map((c) => c.trim())) {
      const [ids = "", ...body] = commit.split("\n");
      const [id = "", ...parents] = ids.trim().split(" ");
      if (!reverted.has(id))
        for (const [, was = ""] of body.join("\n").matchAll(/This reverts commit ([0-9a-f]{40,64})/g))
          reverted.add(was);
      // The merge that took it into the branch was.
      else if (parents.length > 1 && parents.includes(made)) return true;
    }
    if (reverted.has(made)) return true;
    const changed = async (to: string) =>
      (await git.must(top, ["diff-tree", "-r", "--name-only", "--no-renames", "-z", `${made}^1`, to])).stdout
        .split("\0")
        .filter((f) => f !== "" && !f.startsWith(`${CARDS_DIR}/`));
    const [brought, left] = [await changed(made), new Set(await changed(tip))];
    return brought.length > 0 && !brought.some((f) => left.has(f));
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
    if (gone.unsure) throw new ApiError(m.reverted(base, true, false));
    const conflicting = (files: string[]) => new ApiError(m.bringBackConflicts(base, namedFiles(files)));
    // An earlier click made the commit: then the PR couldn't open, or the Dev Lead resolved what conflicted.
    const search = ["rev-list", "-1", `--grep=^${REVERTED_TRAILER}${gone.merge}`, `${main}..${tip}`];
    const made = (await git.must(top, search)).stdout.trim();
    if (made !== "") {
      if (await undone(look, made)) throw new ApiError(m.bringBackUndone(branch));
      const left = await unresolved(look, made);
      if (left.length > 0) throw conflicting(left);
      return made;
    }
    if (root && (await git.uncommitted(root, "")).length > 0) throw new ApiError(m.bringBackBusy(branch));

    const { tree, conflicts } = await reverts.rejoin(look, gone, main);
    const { path = look.path, drop, blobs } = await cardChanges(look, main, tree);
    const card = withBroughtBack((await cardOn(git, top, branch, path)) ?? look.card, gone.merge, toIso(now()));
    const marks = await marked(top, tree, conflicts);
    const kept = conflicts.filter((file) => !marks.includes(file));
    const trailers = [
      `${REVERTED_TRAILER}${gone.merge}`,
      ...marks.map((file) => `${CONFLICT_TRAILER}${file}`),
      ...kept.map((file) => `${KEPT_TRAILER}${file}`),
    ];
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
      const put = await git.move(top, ["update-ref", `refs/${backRef(id)}`, commit]);
      if (put.code !== 0) throw failed("git update-ref", put);
      const theirs = new Map(await Promise.all(kept.map(async (f) => [f, await same(top, tree, main, f)] as const)));
      const sides = [true, false].flatMap((ours) => {
        const files = kept.filter((f) => theirs.get(f) === ours);
        return files.length ? { files: namedFiles(files), of: ours ? base : branch } : [];
      });
      const summary = bringBackNotice(namedFiles(marks), backRef(id), sides);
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
    sent: (dir: string, look: FeatureLook, commit: string): Promise<void> => prs.sentAgain(dir, look, commit),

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
